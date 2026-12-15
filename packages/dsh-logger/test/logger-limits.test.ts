import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DshLogRecord } from '@kalex/dsh-logger-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { createLogger } from '../src/host/logger.ts';

const timestamp = '2026-03-04T05:06:07.008Z';

function writeRecord(record: DshLogRecord, maxFileBytes = 1024): string {
    const directory = mkdtempSync(join(testTempDir(), 'logger-limits-'));
    try {
        const logger = createLogger({ packageName: 'fixture', source: 'host', directory, config: { enabled: true, maxFileBytes } });
        logger.record(record);
        const file = join(directory, 'fixture.jsonl');
        if (!existsSync(file)) return '';
        const line = readFileSync(file, 'utf8');
        expect(Buffer.byteLength(line)).toBeLessThanOrEqual(maxFileBytes);
        expect(line.endsWith('\n')).toBe(true);
        expect(JSON.parse(line)).toHaveProperty('timestamp', timestamp);
        return line;
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

describe('logger record size', () => {
    const stack = 'frame\n'.repeat(300);
    const failure = { code: 'EIO', message: 'read failed' };

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(timestamp) });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('counts the timestamp and newline even when there is no data to shorten', () => {
        const event = 'x'.repeat(1000);
        const limit = Buffer.byteLength(`${JSON.stringify({ timestamp, event, level: 'info', packageName: 'fixture', source: 'host' })}\n`);
        expect(Buffer.byteLength(writeRecord({ event }, limit))).toBe(limit);
        expect(writeRecord({ event }, limit - 1)).toBe('');
    });

    it('drops stacks throughout arrays and causes before sacrificing the cause or other fields', () => {
        const data = { errors: [{ ...failure, stack, cause: { message: 'reset', stack } }], stage: 'read', stack };
        const line = writeRecord({ event: 'failed', data });
        expect(JSON.parse(line)).toMatchObject({ data: { errors: [{ ...failure, cause: { message: 'reset' } }], stage: 'read' } });
        expect(line).not.toContain('frame');
        expect(line).toContain('[Truncated]');
    });

    it('drops a large cause before reducing unrelated details', () => {
        const detail = 'd'.repeat(700);
        const line = writeRecord({
            event: 'failed',
            data: { detail, error: { ...failure, cause: { message: 'nested'.repeat(400), stack } } }
        });
        expect(JSON.parse(line)).toMatchObject({ data: { detail, error: failure } });
        expect(line).not.toContain('nested');
    });

    it('retains nested messages and codes even after a large array', () => {
        const data = { context: Array.from({ length: 5000 }, (_, i) => i), errors: [failure], failureCode: 'TRANSPORT' };
        expect(JSON.parse(writeRecord({ event: 'failed', data }))).toMatchObject({ data: { errors: [failure], failureCode: 'TRANSPORT' } });
    });

    it('prioritizes the main diagnostic over a repeated exception message', () => {
        const data = { error: { message: 'nested'.repeat(500), stack }, message: 'The model is not supported', failureCode: 'PI_AI_ERROR' };
        expect(JSON.parse(writeRecord({ event: 'failed', data }))).toMatchObject({
            data: { message: data.message, failureCode: data.failureCode }
        });
    });

    it('keeps the code and a Unicode message prefix when the message alone exceeds the limit', () => {
        const data = { error: { code: 502, message: 'сбой\n"'.repeat(500) } };
        const line = writeRecord({ event: 'failed', data });
        expect(JSON.parse(line)).toMatchObject({ data: { error: { code: 502, message: expect.stringMatching(/^сбой/) } } });
        expect(line).toContain('[Truncated]');
    });

    it('includes the final newline and keeps complete Unicode code points in a string prefix', () => {
        const prefix = '\u{10400}'.repeat(250);
        const expected = writeRecord({ event: 'failed', data: `${prefix}[Truncated]` }, 2048);
        const limit = Buffer.byteLength(expected);
        expect(limit).toBeGreaterThan(1024);
        expect(writeRecord({ event: 'failed', data: prefix.repeat(2) }, limit)).toBe(expected);
        expect(writeRecord({ event: 'failed', data: prefix.repeat(2) }, limit - 1)).toBe(expected.replace('\u{10400}', ''));
    });

    it('skips the record when even the marker leaves no room for the newline', () => {
        const event = 'x'.repeat(1000);
        const limit = Buffer.byteLength(writeRecord({ event, data: '[Truncated]' }, 2048));
        expect(writeRecord({ event, data: stack }, limit - 1)).toBe('');
    });

    it('redacts free text in all three envelope fields', () => {
        const line = writeRecord({ event: 'failed accountId=example', phase: 'read token=example', operation: 'write password=example' });
        expect(JSON.parse(line)).toMatchObject({
            event: 'failed accountId=[Redacted]',
            phase: 'read token=[Redacted]',
            operation: 'write password=[Redacted]'
        });
    });
});
