import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { createOptionalLogger, type DshLogger } from '@kalex/dsh-logger-core';
import { describe, expect, it, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { DshLoggerService } from '../src/host/index.ts';
import { LoggerSettings } from '../src/host/settings.ts';

const packages = ['@kalex/dsh-agents-router', '@kalex/dsh-openai-hub', '@kalex/dsh-proxy-provider', '@kalex/dsh-workspace-manager'];

function fileName(name: string): string {
    return `${name.replace('/', '-')}.jsonl`;
}

describe('real Cordis logger discovery', () => {
    it('writes only sanitized records from enabled bindings without restarting consumers', async ({ onTestFinished }) => {
        const root = new Context();
        const path = mkdtempSync(join(testTempDir(), 'logger-consumers-'));
        onTestFinished(() => rmSync(path, { recursive: true, force: true }));
        vi.stubEnv('DSH_PROFILE_PATH', path);
        onTestFinished(() => {
            vi.unstubAllEnvs();
        });
        const settings = new LoggerSettings(root, { enabled: false, path });
        const handles: DshLogger[] = [];
        const consumers = [];
        for (const packageName of packages) {
            const consumer = await root.plugin({
                name: `file:///plugins/${packageName}/lib/index.js`,
                apply(context: Context) {
                    handles.push(createOptionalLogger(context, packageName));
                }
            });
            onTestFinished(() => consumer.dispose());
            consumers.push(consumer);
        }
        const mount = async (enabled: boolean) => {
            const plugins = Object.fromEntries(packages.map(packageName => [packageName, { enabled }]));
            const provider = await root.plugin({
                name: 'logger-provider',
                apply(context: Context) {
                    void new DshLoggerService(context, { enabled, path, plugins });
                }
            });
            onTestFinished(() => provider.dispose());
            const flush = await root.plugin({ apply() {} });
            await flush.dispose();
            return provider;
        };

        expect(handles).toHaveLength(packages.length);
        for (const handle of handles) handle.record({ event: 'absent' });
        const disabled = await mount(false);
        expect((await settings.read()).packageNames).toEqual(packages);
        for (const handle of handles) handle.record({ event: 'disabled' });
        expect(readdirSync(path)).toEqual([]);
        await disabled.dispose();
        expect((await settings.read()).packageNames).toEqual([]);

        const enabled = await mount(true);
        expect((await settings.read()).packageNames).toEqual(packages);
        expect(handles).toHaveLength(packages.length);
        const timestamp = '2026-03-04T05:06:07.008Z';
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(timestamp) });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        for (const handle of handles) {
            handle.record({ event: 'enabled', data: { items: [{ status: 'ok', accessToken: 'omit', API_KEY: 'omit' }] } });
        }
        await enabled.dispose();
        for (const handle of handles) handle.record({ event: 'detached' });
        expect(readdirSync(path).toSorted()).toEqual(packages.map(fileName));
        for (const packageName of packages) {
            const file = join(path, fileName(packageName));
            expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
                timestamp,
                packageName,
                source: 'host',
                level: 'info',
                event: 'enabled',
                data: { items: [{ status: 'ok' }] }
            });
        }
        for (const consumer of consumers) await consumer.dispose();
        await mount(false);
        expect((await settings.read()).packageNames).toEqual([]);
    });
});
