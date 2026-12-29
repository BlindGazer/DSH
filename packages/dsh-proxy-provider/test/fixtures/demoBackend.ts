import { observeCatalog } from '../../src/client/app/modelCatalog.ts';
import { proxyStore } from '../../src/client/app/proxyStore.ts';
import type { FileTransfer } from '../../src/client/features/import-export/hooks/useImportExportHandlers.ts';
import type { KalexProviderProxyConfig, ProxyStateSnapshot, SanitizedProxyConfig } from '../../src/shared/models/ProxyModels.ts';
import { compileRoutingTable, createRouteOrder } from '../../src/shared/utils/providerRouting.ts';
import { available, providers as catalog } from './providers.ts';

export const initialConfig: SanitizedProxyConfig = {
    defaultTestUrl: 'https://check.example',
    providerBindings: { 'openai-hub': 'studio' },
    profiles: [
        {
            id: 'studio',
            name: 'Studio EU',
            host: 'eu.proxy.example',
            port: 8443,
            protocol: 'https',
            ignoreSslErrors: false,
            auth: { enabled: false, hasCredentials: false, usernameMask: '' }
        },
        {
            id: 'build',
            name: 'Build network',
            host: 'build.proxy.example',
            port: 1080,
            protocol: 'socks5',
            ignoreSslErrors: false,
            auth: { enabled: true, hasCredentials: true, usernameMask: 'd***o' }
        }
    ]
};

const { providers, ordered } = createRouteOrder().prepare(catalog, initialConfig.providerBindings);

export function demoState(config: SanitizedProxyConfig = initialConfig): ProxyStateSnapshot {
    const { routes, conflicts } = compileRoutingTable(ordered, config, false);
    return { providers, config, routes, conflicts };
}

// Тесты и демо не читают и не записывают файлы, не открывают сетевые соединения и не хранят логины и пароли.
export const demoFiles: FileTransfer = {
    sample: async () => JSON.stringify({ ...initialConfig, encryptedCredentials: true }),
    download: () => {}
};

const delay = () => new Promise<void>(resolve => setTimeout(resolve, 1500));
const plainDemoFiles = {
    ...demoFiles,
    async sample() {
        await delay();
        return JSON.stringify(initialConfig);
    }
};

export const samples = {
    slow: plainDemoFiles,
    revokeImport: {
        ...demoFiles,
        sample() {
            // Отзыв во время чтения не должен позволить старому файлу заменить сохранённые профили.
            const read = plainDemoFiles.sample();
            proxyStore.publish({ error: 'proxyOwnerRequired' });
            return read;
        }
    }
};

function sanitize(input: KalexProviderProxyConfig, saved: SanitizedProxyConfig): SanitizedProxyConfig {
    return {
        defaultTestUrl: input.defaultTestUrl || initialConfig.defaultTestUrl,
        providerBindings: input.providerBindings,
        profiles: input.profiles.map(({ auth, ...profile }) => {
            const old = saved.profiles.find(p => p.id === profile.id);
            const hasCredentials = Boolean(auth?.enabled && (auth.username || auth.password || old?.auth.hasCredentials));
            return { ...profile, auth: { enabled: Boolean(auth?.enabled), hasCredentials, usernameMask: hasCredentials ? 'd***o' : '' } };
        })
    };
}

export const scenarios = ['normal', 'conflict', 'empty', 'loading', 'loadError', 'denied', 'slow', 'revokeImport', 'bindError'] as const;
export const failures = ['failSave', 'failTest', 'failTcp', 'failTls', 'failPassword', 'failTransfer'] as const;
export type Failure = (typeof failures)[number];

export function createDemoBackend() {
    let config = initialConfig;
    let scenario: (typeof scenarios)[number] = 'normal';
    let catalogState: 'empty' | 'error' | 'ready' = 'ready';
    const models = observeCatalog({
        async readCatalog() {
            if (catalogState === 'error') throw new Error('Synthetic catalog failure');
            return { status: 'ready', value: { routableProviders: catalogState === 'empty' ? [] : [...available] } };
        }
    });
    let failure: Failure | undefined;
    let onConsumed: (() => void) | undefined;
    function consume(key: Failure) {
        if (failure !== key) return false;
        failure = undefined;
        onConsumed?.();
        onConsumed = undefined;
        return true;
    }
    function show() {
        proxyStore.publish({ ...demoState(config), loading: false, error: null, routableProviders: available });
    }
    return {
        show,
        refreshCatalog(state: typeof catalogState) {
            catalogState = state;
            models.refresh();
        },
        reset(mode: (typeof scenarios)[number]) {
            models.dispose();
            scenario = mode;
            failure = undefined;
            onConsumed = undefined;
            if (mode === 'denied') {
                proxyStore.publish({ error: 'proxyOwnerRequired' });
                return;
            }
            proxyStore.cancelRefresh();
            config =
                mode === 'empty'
                    ? { ...initialConfig, profiles: [], providerBindings: {} }
                    : mode === 'conflict'
                      ? { ...initialConfig, providerBindings: { 'openai-hub': 'studio', 'deepseek-account': 'build' } }
                      : initialConfig;
            show();
            if (mode === 'loading') proxyStore.publish({ loading: true });
            if (mode === 'loadError') proxyStore.publish({ error: 'Failed to load proxy settings' });
        },
        failNext(key?: Failure, consumed?: () => void) {
            failure = key;
            onConsumed = consumed;
        },
        async request(url: string, init: RequestInit): Promise<Response> {
            if (scenario === 'slow' || scenario === 'bindError') {
                const owner = proxyStore.lifetime;
                await delay();
                if (owner !== proxyStore.lifetime) return new Response(null, { status: 409 });
            }
            if (scenario === 'denied') return new Response(null, { status: 403 });
            const body = JSON.parse(String(init.body ?? '{}'));
            const operation = url.split('/').at(-1);
            if ((operation === 'export' || operation === 'import') && consume('failTransfer')) return new Response(null, { status: 400 });
            switch (operation) {
                case 'config':
                    if (consume('failSave')) return new Response(null, { status: 503 });
                    config = sanitize(body, config);
                    break;
                case 'bind':
                    if (scenario === 'bindError') return new Response(null, { status: 502 });
                    config = { ...config, providerBindings: { ...config.providerBindings, [body.providerId]: body.profileId } };
                    break;
                case 'test': {
                    if (consume('failTcp'))
                        return Response.json({
                            ok: false,
                            tcpOk: false,
                            httpOk: false,
                            tcpTimeoutMs: 5000,
                            failureReason: 'testTcpUnreachable'
                        });
                    const target = typeof body.testUrl === 'string' ? body.testUrl.trim() : '';
                    if (target && (!/^https?:\/\//i.test(target) || !URL.canParse(target)))
                        return Response.json({ ok: false, tcpOk: true, httpOk: false, tcpLatencyMs: 18, failureReason: 'testInvalidUrl' });
                    if (consume('failTls'))
                        return Response.json({ ok: false, tcpOk: true, httpOk: false, tcpLatencyMs: 18, failureReason: 'testTlsError' });
                    const failed = consume('failTest');
                    return Response.json({
                        ok: !failed,
                        tcpOk: true,
                        httpOk: !failed,
                        tcpLatencyMs: 18,
                        latencyMs: 86,
                        status: failed ? 407 : 200,
                        ...(failed && { failureReason: 'testProxyAuthRequired' })
                    });
                }
                case 'import':
                    if (body.password && consume('failPassword'))
                        return Response.json({ ok: false, error: 'Invalid password for encrypted credentials' }, { status: 400 });
                    config = body.skipCredentials
                        ? {
                              ...initialConfig,
                              profiles: initialConfig.profiles.map(p => ({
                                  ...p,
                                  auth: { enabled: false, hasCredentials: false, usernameMask: '' }
                              }))
                          }
                        : initialConfig;
                    break;
                case 'export':
                    return Response.json({
                        ok: true,
                        exportData: { ...config, version: 1, encryptedCredentials: Boolean(body.includeCredentials) }
                    });
                case 'state':
                    if (scenario === 'revokeImport' && proxyStore.snapshot.error === 'proxyOwnerRequired')
                        proxyStore.publish({ routableProviders: available });
                    break;
                default:
                    throw new Error('Unexpected demo operation');
            }
            return Response.json({ ok: true, ...demoState(config) });
        }
    };
}
