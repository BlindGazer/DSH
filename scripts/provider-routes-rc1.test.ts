import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { DshLogRecord } from '@kalex/dsh-logger-core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type * as LoggerHost from '../packages/dsh-logger/src/host/index.ts';
import {
    accountId,
    codexId,
    mountHub,
    privateMarkers,
    streamCodex,
    streamHub,
    token
} from '../packages/dsh-openai-hub/test/utils/tests/mocks/transport.ts';
import type * as ProxyHost from '../packages/dsh-proxy-provider/src/host/index.ts';
import { closeServer, listen } from '../packages/dsh-proxy-provider/test/testServer.ts';
import { testTempDir } from '../packages/test-temp.ts';

const loggerEntry = new URL('../packages/dsh-logger/lib/host.js', import.meta.url);
const proxyEntry = new URL('../packages/dsh-proxy-provider/lib/index.js', import.meta.url);
const auth = { enabled: true, username: 'synthetic-user', password: 'synthetic-password' };
const encoded = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');

function isolateProfile() {
    const home = mkdtempSync(join(testTempDir(), 'provider-routes-'));
    onTestFinished(() => {
        vi.unstubAllEnvs();
        rmSync(home, { force: true, recursive: true });
    });
    for (const name of ['DSH_HOME', 'DSH_PROFILE_PATH', 'DSH_PROFILE_DIR', 'LOCALAPPDATA']) vi.stubEnv(name, home);
    return join(home, 'logs');
}

async function rejectingProxy() {
    const attempts: { target: string | undefined; authorized: boolean; leakedAccount: boolean }[] = [];
    const server = createServer();
    server.on('connect', (request, socket) => {
        attempts.push({
            target: request.url,
            authorized: request.headers['proxy-authorization'] === `Basic ${encoded}`,
            leakedAccount: Boolean(request.headers.authorization || request.headers['chatgpt-account-id'])
        });
        // Туннель не открываем, запрос к поставщику не пересылаем.
        socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    });
    const port = await listen(server);
    onTestFinished(() => closeServer(server));
    return { port, attempts };
}

describe.each([true, false])('Hub and Codex on a shared endpoint, Logger: %s', logger => {
    it.each(['openai-hub', 'openai-codex'])('does not bypass the failing proxy assigned only to %s', async provider => {
        const path = isolateProfile();
        const { port, attempts } = await rejectingProxy();
        const { adapter, requests } = await mountHub(async ctx => {
            if (logger) {
                const host: typeof LoggerHost = await import(/* @vite-ignore */ loggerEntry.href);
                await ctx.plugin(host.DshLoggerService, { enabled: true, path, level: 'info' });
            }
            const proxy: typeof ProxyHost = await import(/* @vite-ignore */ proxyEntry.href);
            await ctx.plugin({
                name: proxy.name,
                apply(scope) {
                    proxy.apply(scope as ProxyHost.CordisHostPluginContext, {
                        profiles: [{ id: 'test', name: 'Test', protocol: 'http', host: '127.0.0.1', port, auth, ignoreSslErrors: false }],
                        providerBindings: { [provider]: 'test' }
                    });
                }
            });
        });

        const hubProxied = provider === 'openai-hub';
        const directId = hubProxied ? codexId : accountId;
        const results = await Promise.all([streamHub(adapter), streamCodex()]);
        expect(attempts).toEqual([{ target: 'chatgpt.com:443', authorized: true, leakedAccount: false }]);
        expect(results).toEqual(hubProxied ? ['error', 'stop'] : ['stop', 'error']);
        expect(requests.map(request => request.headers.get('chatgpt-account-id'))).toEqual([directId]);
        expect(requests[0]?.headers.get('authorization') === `Bearer ${token(directId)}`).toBe(true);
        expect(requests[0]?.headers.has('proxy-authorization')).toBe(false);
        if (!logger) {
            expect(existsSync(path)).toBe(false);
            return;
        }
        const logs = readdirSync(path)
            .map(file => readFileSync(join(path, file), 'utf8'))
            .join('\n');
        const records: DshLogRecord[] = logs
            .split('\n')
            .filter(Boolean)
            .map(line => JSON.parse(line));
        expect(records).toContainEqual(
            expect.objectContaining({
                event: 'provider_request',
                data: expect.objectContaining({ phase: hubProxied ? 'failed' : 'completed' })
            })
        );
        for (const marker of [auth.username, auth.password, encoded, ...privateMarkers]) expect(logs.includes(marker)).toBe(false);
    });
});
