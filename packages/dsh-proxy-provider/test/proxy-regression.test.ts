import { randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { registerHttpRoutes } from '../src/host/api/httpRoutes.ts';
import type { MasterKeyProvider, ProfileDispatcherLifecycle, ProxyConfigStorage } from '../src/host/models/ProxyServiceContracts.ts';
import { normalizeProxyConfig, sanitizeConfigForClient, serializeConfigForDisk } from '../src/host/services/configNormalizer.ts';
import { testProxyConnection } from '../src/host/services/connectionTest.ts';
import { createProviderProxyController } from '../src/host/services/controller.ts';
import { decryptAuthSecret, encryptAuthSecret } from '../src/host/services/cryptoStore.ts';
import type { ProxyProfile } from '../src/shared/models/ProxyModels.ts';
import { closeServer, listen } from './testServer.ts';

function createMemoryController(
    masterKey: Uint8Array,
    extraProviders: Record<string, { readonly name: string; readonly baseUrl: string }> = {}
) {
    let storedConfig = normalizeProxyConfig({}, masterKey);
    const configStorage: ProxyConfigStorage = {
        load: (_path, fallback, key) => normalizeProxyConfig(fallback, key),
        save: (_path, config) => {
            storedConfig = config;
        }
    };
    const masterKeyProvider: MasterKeyProvider = {
        getOrCreate: () => masterKey
    };
    const dispatcherManager: ProfileDispatcherLifecycle = {
        getDispatcher: async () => ({}),
        syncProfiles: async () => {},
        closeAll: async () => {}
    };
    const controller = createProviderProxyController({
        storagePath: 'memory-only',
        initialConfig: storedConfig,
        configStorage,
        masterKeyProvider,
        dispatcherManager,
        extraProviders,
        fetchTarget: { fetch: globalThis.fetch }
    });
    return { controller, getStoredConfig: () => storedConfig };
}

describe('proxy regression coverage', () => {
    it('validates HTTP Basic authentication and reports 407 for rejected credentials', async () => {
        const expectedAuthorization = `Basic ${Buffer.from('fixture-user:fixture-pass').toString('base64')}`;
        const receivedAuthorization: string[] = [];
        const targetPaths: string[] = [];
        const target = http.createServer((request, response) => {
            targetPaths.push(request.url ?? '');
            response.writeHead(404);
            response.end('target reached');
        });
        const targetUrl = `http://127.0.0.1:${await listen(target)}/probe`;
        const proxyServer = http.createServer((request, response) => {
            const authorization = request.headers['proxy-authorization'];
            if (typeof authorization === 'string') receivedAuthorization.push(authorization);
            if (authorization !== expectedAuthorization) {
                response.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="test"' });
                response.end('Proxy auth required');
                return;
            }
            if (request.url !== targetUrl) {
                response.writeHead(400).end();
                return;
            }
            http.get(targetUrl, upstream => {
                response.writeHead(upstream.statusCode ?? 502);
                upstream.pipe(response);
            }).on('error', () => response.writeHead(502).end());
        });
        try {
            const profile: ProxyProfile = {
                id: 'http-proxy',
                name: 'HTTP proxy',
                protocol: 'http',
                host: '127.0.0.1',
                port: await listen(proxyServer),
                auth: { enabled: true, username: 'fixture-user', password: 'wrong-pass' },
                ignoreSslErrors: false
            };
            const rejected = await testProxyConnection(profile, targetUrl);
            expect(receivedAuthorization).toEqual([`Basic ${Buffer.from('fixture-user:wrong-pass').toString('base64')}`]);
            expect(targetPaths).toEqual([]);
            expect(rejected).toMatchObject({ ok: false, tcpOk: true, httpOk: false, status: 407, failureReason: 'testProxyAuthRequired' });

            const accepted = await testProxyConnection(
                { ...profile, auth: { enabled: true, username: 'fixture-user', password: 'fixture-pass' } },
                targetUrl
            );
            expect(receivedAuthorization.at(-1)).toBe(expectedAuthorization);
            expect(targetPaths).toEqual(['/probe']);
            expect(accepted).toMatchObject({ ok: true, tcpOk: true, httpOk: true, status: 404 });
        } finally {
            await Promise.all([closeServer(target), closeServer(proxyServer)]);
        }
    });

    it.each([
        { code: 407, reason: 'testProxyAuthRequired', status: 407 },
        { code: 502, reason: 'testHttpRequestFailed', status: undefined }
    ])('distinguishes HTTP $code when the proxy refuses an HTTPS tunnel', async ({ code, reason, status }) => {
        const proxy = http.createServer();
        let destination = '';
        proxy.on('connect', (request, socket) => {
            destination = request.url ?? '';
            socket.end(`HTTP/1.1 ${code} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
        });
        const port = await listen(proxy);
        try {
            const result = await testProxyConnection(
                { id: 'proxy', name: 'Proxy', protocol: 'http', host: '127.0.0.1', port, ignoreSslErrors: false },
                'https://target.test/probe'
            );
            expect(destination).toBe('target.test:443');
            expect(result).toMatchObject({ ok: false, tcpOk: true, httpOk: false, failureReason: reason });
            expect(result.status).toBe(status);
        } finally {
            await closeServer(proxy);
        }
    });

    it('registers only exact owner routes and never echoes backend failures', async () => {
        const { controller } = createMemoryController(randomBytes(32));
        const fail = vi.fn(async () => {
            throw new Error('Fixture private diagnostic');
        });
        const onError = vi.fn();
        const routes = new Map<string, (request: Request) => Promise<Response>>();
        registerHttpRoutes(
            {
                inject(deps, callback) {
                    expect(deps).toEqual(['connection']);
                    callback({
                        effect: setup => setup(),
                        connection: {
                            fetch: {
                                register(route) {
                                    expect(route.requestBody).toBe('streaming');
                                    for (const method of route.methods) routes.set(`${method} ${route.path}`, route.fetch);
                                    return async () => {};
                                }
                            }
                        }
                    });
                }
            },
            { ...controller, testConnection: fail, updateConfig: fail },
            onError
        );
        const post = (action: string, body: object, site = 'same-origin') => {
            const path = `/api/dsh-proxy-provider/${action}`;
            const route = routes.get(`POST ${path}`);
            if (!route) throw new Error('Missing exact route');
            return route(
                new Request(`http://shell.test${path}`, { method: 'POST', headers: { 'sec-fetch-site': site }, body: JSON.stringify(body) })
            );
        };
        try {
            expect([...routes.keys()].toSorted()).toEqual(
                ['GET export', 'GET state', 'POST bind', 'POST config', 'POST export', 'POST import', 'POST test'].map(key =>
                    key.replace(' ', ' /api/dsh-proxy-provider/')
                )
            );
            expect((await post('config', { profiles: [] }, 'cross-site')).status).toBe(403);
            expect((await post('config', {})).status).toBe(400);
            expect(fail).not.toHaveBeenCalled();
            const response = await post('test', { profile: { host: 'proxy.test', port: 8080 } });
            expect(response.status).toBe(500);
            expect(await response.json()).toStrictEqual({ ok: false, tcpOk: false, httpOk: false, failureReason: 'testRequestFailed' });
            const config = await post('config', { profiles: [] });
            expect(config.status).toBe(500);
            expect(config.headers.get('cache-control')).toBe('no-store');
            expect(await config.json()).toStrictEqual({ ok: false });
            const encrypted = await post('import', { profiles: [{ auth: { exportCipher: 'synthetic' } }] });
            expect(encrypted.status).toBe(400);
            expect(await encrypted.text()).toContain('PASSWORD_REQUIRED:');
            expect(onError.mock.calls).toEqual([['test'], ['config']]);
        } finally {
            await controller.dispose();
        }
    });

    it.each([
        { message: 'Proxy Authentication Required', reason: 'testProxyAuthRequired', status: 407 },
        { message: 'SELF_SIGNED certificate', reason: 'testTlsError', status: undefined },
        { message: 'Deadline reached', name: 'TimeoutError', reason: 'testHttpTimeout', status: undefined },
        { message: 'Connection expired', code: 'UND_ERR_CONNECT_TIMEOUT', reason: 'testHttpTimeout', status: undefined },
        { message: 'connect ECONNRESET 127.0.0.1:4070', reason: 'testHttpRequestFailed', status: undefined },
        { message: 'Request failed', reason: 'testHttpRequestFailed', status: undefined }
    ])('returns $reason without forwarding exception details', async ({ message, reason, status, name, code }) => {
        const server = net.createServer();
        const port = await listen(server);
        const profile: ProxyProfile = {
            id: 'proxy',
            name: 'Proxy',
            protocol: 'http',
            host: '127.0.0.1',
            port,
            ignoreSslErrors: false
        };
        const target = 'https://target.test/private-probe-path';
        try {
            const result = await testProxyConnection(profile, target, async () => {
                throw new Error('Fetch failed', {
                    cause: Object.assign(new Error(`${message}: ${target}`), { name: name ?? 'Error', code })
                });
            });

            expect(result).toMatchObject({ ok: false, tcpOk: true, httpOk: false, failureReason: reason });
            expect(result.status).toBe(status);
            expect(result).not.toHaveProperty('error');
            expect(JSON.stringify(result)).not.toContain(target);
        } finally {
            await closeServer(server);
        }
    });

    it.each(['https://[invalid/private-path', 'file:///private-path', 'private-path'])(
        'rejects invalid test URL %s before HTTP dispatch',
        async target => {
            const server = net.createServer();
            const port = await listen(server);
            const profile: ProxyProfile = { id: 'proxy', name: 'Proxy', protocol: 'http', host: '127.0.0.1', port, ignoreSslErrors: false };
            const fetchImpl = vi.fn(async () => ({ status: 200 }));
            try {
                const result = await testProxyConnection(profile, target, fetchImpl);
                expect(result).toStrictEqual({
                    ok: false,
                    tcpOk: true,
                    httpOk: false,
                    tcpLatencyMs: expect.any(Number),
                    failureReason: 'testInvalidUrl'
                });
                expect(fetchImpl).not.toHaveBeenCalled();
            } finally {
                await closeServer(server);
            }
        }
    );

    it('reports a SOCKS5 CONNECT refusal without returning the target or reply details', async () => {
        const server = net.createServer(socket => {
            socket.once('data', () => {
                socket.write(Buffer.from([5, 0]));
                socket.once('data', () => socket.end(Buffer.from([5, 5, 0, 1, 0, 0, 0, 0, 0, 0])));
            });
        });
        const port = await listen(server);
        const profile: ProxyProfile = { id: 'proxy', name: 'Proxy', protocol: 'socks5', host: '127.0.0.1', port, ignoreSslErrors: false };
        try {
            const result = await testProxyConnection(profile, 'http://target.test/private-path');
            expect(result).toStrictEqual({
                ok: false,
                tcpOk: true,
                httpOk: false,
                tcpLatencyMs: expect.any(Number),
                latencyMs: expect.any(Number),
                failureReason: 'testSocksRefused'
            });
        } finally {
            await closeServer(server);
        }
    });

    it('selects only bound provider routes and clears aliases on unbind', async () => {
        const profile: ProxyProfile = {
            id: 'socks-profile',
            name: 'SOCKS5 proxy',
            protocol: 'socks5',
            host: '127.0.0.1',
            port: 1080,
            ignoreSslErrors: false
        };
        const { controller } = createMemoryController(randomBytes(32), {
            proxied: { name: 'Proxied provider', baseUrl: 'https://proxied.test/v1' },
            direct: { name: 'Direct provider', baseUrl: 'https://direct.test/v1' }
        });
        try {
            await controller.updateConfig({
                profiles: [profile],
                providerBindings: { proxied: 'socks-profile' }
            });
            const routes = controller.getStateSnapshot().routes;
            expect(routes['proxied.test']).toBe('socks-profile');
            expect(routes['direct.test']).toBeUndefined();

            await controller.bindProvider('proxied', null);
            expect(controller.getStateSnapshot().routes['proxied.test']).toBeUndefined();
            expect(controller.getStateSnapshot().config.providerBindings.proxied).toBeUndefined();

            await controller.updateConfig({
                profiles: [profile],
                providerBindings: { deepseek: 'socks-profile' }
            });
            await controller.bindProvider('deepseek-official', null);
            expect(controller.getStateSnapshot().routes['api.deepseek.com']).toBeUndefined();
            expect(controller.getStateSnapshot().config.providerBindings.deepseek).toBeUndefined();
        } finally {
            await controller.dispose();
        }
    });

    it('encrypts stored credentials and omits plaintext secrets from client snapshots', () => {
        const masterKey = randomBytes(32);
        const username = 'fixture-user';
        const password = 'fixture-pass';
        const encrypted = encryptAuthSecret(username, password, masterKey);
        const decrypted = decryptAuthSecret(encrypted, masterKey);
        const config = normalizeProxyConfig(
            {
                profiles: [
                    {
                        id: 'encrypted-profile',
                        name: 'Encrypted profile',
                        protocol: 'http',
                        host: 'proxy.test',
                        port: 8080,
                        auth: { enabled: true, username, password }
                    }
                ]
            },
            masterKey
        );
        const serialized = JSON.stringify(serializeConfigForDisk(config, masterKey));
        const snapshot = JSON.stringify(sanitizeConfigForClient(config));

        expect(decrypted).toEqual({ username, password });
        expect(serialized).not.toContain(username);
        expect(serialized).not.toContain(password);
        expect(serialized).toContain('cipher');
        expect(snapshot).not.toContain(username);
        expect(snapshot).not.toContain(password);
        expect(snapshot).toContain('hasCredentials');
    });

    it('skips credentials from the file but retains existing credentials only for a matching profile ID', async ({ onTestFinished }) => {
        const { controller } = createMemoryController(randomBytes(32));
        onTestFinished(() => controller.dispose());
        const profile = { id: 'build', name: 'Build', host: 'proxy.test', port: 1080, auth: { enabled: true, username: 'source' } };
        await controller.updateConfig({ profiles: [profile, { ...profile, id: 'new' }] });
        const payload = controller.exportConfig({ includeCredentials: true, password: 'synthetic' });
        const saved = await controller.updateConfig({ profiles: [{ ...profile, auth: { enabled: true, username: 'local' } }] });
        const { config } = await controller.importConfig({ payload, skipCredentials: true });
        expect(config.profiles.map(p => p.auth)).toEqual([
            saved.config.profiles[0]?.auth,
            { enabled: true, hasCredentials: false, usernameMask: '' }
        ]);
        expect(config.profiles[0]?.auth.hasCredentials).toBe(true);
    });

    it('exports portable encrypted credentials and imports them with the passphrase on another key', async () => {
        const passphrase = 'test-only-passphrase';
        const source = createMemoryController(randomBytes(32));
        const destination = createMemoryController(randomBytes(32));
        const profile = {
            id: 'portable-profile',
            name: 'Portable profile',
            protocol: 'socks5',
            host: 'proxy.test',
            port: 1080,
            auth: { enabled: true, username: 'fixture-user', password: 'fixture-pass' },
            ignoreSslErrors: false
        } as const;
        await source.controller.updateConfig({ profiles: [profile], providerBindings: { google: profile.id } });

        const sanitizedExport = source.controller.exportConfig();
        expect(sanitizedExport.encryptedCredentials).toBe(false);
        expect(JSON.stringify(sanitizedExport)).not.toContain('fixture-user');
        expect(JSON.stringify(sanitizedExport)).not.toContain('fixture-pass');

        const portableExport = source.controller.exportConfig({ includeCredentials: true, password: passphrase });
        expect(portableExport.encryptedCredentials).toBe(true);
        expect(portableExport.profiles[0]?.auth.exportCipher).toBeTypeOf('string');
        expect(JSON.stringify(portableExport)).not.toContain('fixture-user');
        expect(JSON.stringify(portableExport)).not.toContain('fixture-pass');
        await expect(destination.controller.importConfig(portableExport, 'incorrect-passphrase')).rejects.toThrow(
            'Invalid password for encrypted credentials'
        );
        await destination.controller.importConfig(portableExport, passphrase);

        const importedProfile = destination.controller.resolveProfileWithSecrets({
            id: 'portable-profile',
            name: 'Portable profile',
            protocol: 'socks5',
            host: 'proxy.test',
            port: 1080,
            auth: { enabled: true },
            ignoreSslErrors: false
        });
        expect(destination.controller.resolveProfileForUrl('https://generativelanguage.googleapis.com/v1beta')).toEqual(importedProfile);
        expect(importedProfile?.auth?.username).toBe('fixture-user');
        expect(importedProfile?.auth?.password).toBe('fixture-pass');
        expect(destination.getStoredConfig().profiles[0]?.auth?.username).toBe('fixture-user');

        await source.controller.dispose();
        await destination.controller.dispose();
    });
});
