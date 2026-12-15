import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClientLogger, createHostLogger, type LogLevel, type LogSource } from '@kalex/dsh-logger-core';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createHubLogger } from '../../dsh-openai-hub/src/host/logging.ts';
import { PackageId } from '../../dsh-openai-hub/src/shared/constants/runtime.ts';
import { OpenAIHubLogRecordSchema } from '../../dsh-openai-hub/src/shared/logging.ts';
import { testTempDir } from '../../test-temp.ts';
import { createLogger } from '../src/host/logger.ts';
import { isControlledLoggerFile } from '../src/host/service.ts';

const timestamp = '2026-03-04T05:06:07.008Z';
const later = '2026-03-04T05:06:08.009Z';

function fixture(packageName = 'fixture') {
    const directory = mkdtempSync(join(testTempDir(), 'logger-time-'));
    onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
    const file = join(directory, `${packageName.replace('/', '-')}.jsonl`);
    return { directory, packageName, file };
}

describe('JSONL timestamps', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(timestamp) });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each<LogSource>(['host', 'client'])('stamps every %s level at write time without trusting input metadata', source => {
        const { directory, packageName, file } = fixture();
        const logger = createLogger({ directory, packageName, source, config: { enabled: true, level: 'debug' } });
        const facade = source === 'host' ? createHostLogger(logger) : createClientLogger({}, logger);
        const forged = Object.freeze({ event: 'minimal', timestamp: '2000-01-01T00:00:00.000Z' });
        logger.record(forged);
        vi.setSystemTime(new Date(later));
        const levels: LogLevel[] = ['debug', 'info', 'warn', 'error'];
        for (const level of levels) facade[level]('sample', { timestamp: 123, accessToken: 'omit' });

        const lines = readFileSync(file, 'utf8').trimEnd().split('\n');
        expect(lines.map(line => JSON.parse(line))).toStrictEqual([
            { timestamp, event: 'minimal', source, packageName, level: 'info' },
            ...levels.map(level => ({ timestamp: later, event: 'sample', source, packageName, level, data: { timestamp: 123 } }))
        ]);
    });

    it('preserves old lines and keeps the new timestamp outside filtering and data sanitization', () => {
        const { directory, packageName, file } = fixture();
        const legacy = '{"event":"old","level":"info","source":"host","packageName":"fixture"}\n';
        writeFileSync(file, legacy);
        const logger = createLogger({
            directory,
            packageName,
            source: 'host',
            config: { enabled: true, level: 'warn', sanitizer: { keys: ['timestamp'] } }
        });
        logger.record({ event: 'skipped' });
        expect(readFileSync(file, 'utf8')).toBe(legacy);
        logger.record({ event: 'saved', level: 'warn', data: { timestamp: 'omit', count: 2 } });
        const content = readFileSync(file, 'utf8');
        expect(content.startsWith(legacy)).toBe(true);
        expect(JSON.parse(content.slice(legacy.length))).toStrictEqual({
            timestamp,
            event: 'saved',
            level: 'warn',
            packageName,
            source: 'host',
            data: { count: 2 }
        });
        expect(isControlledLoggerFile(file)).toBe(true);
    });

    it('validates a persisted Hub failure with a single UTC timestamp and sanitized diagnostics', async () => {
        const { directory, packageName, file } = fixture(PackageId);
        const logger = createLogger({ directory, packageName, source: 'host', config: { enabled: true } });
        const log = createHubLogger(logger);
        const requestId = 'c25c3b19-e650-40e6-a229-dcab451d68a9';
        await log({ event: 'provider_request', phase: 'failed', httpStatus: 407, requestId, message: 'Rejected accountId=omit' });

        const row = OpenAIHubLogRecordSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
        expect(row).toStrictEqual({
            timestamp,
            source: 'host',
            packageName,
            level: 'error',
            event: 'provider_request',
            data: { event: 'provider_request', phase: 'failed', httpStatus: 407, requestId, message: 'Rejected accountId=[Redacted]' }
        });
        for (const invalid of [undefined, 'not a date', '2026-03-04T05:06:07Z', '2026-03-04T05:06:07.008+03:00']) {
            expect(OpenAIHubLogRecordSchema.safeParse({ ...row, timestamp: invalid }).success).toBe(false);
        }
        expect(OpenAIHubLogRecordSchema.safeParse({ ...row, data: { ...row.data, timestamp } }).success).toBe(false);
    });
});
