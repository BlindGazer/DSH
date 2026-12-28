import { proxyStore } from '../../src/client/app/proxyStore.ts';
import type { FileTransfer } from '../../src/client/features/import-export/hooks/useImportExportHandlers.ts';
import type { KalexProviderProxyConfig, ProxyStateSnapshot, SanitizedProxyConfig } from '../../src/shared/models/ProxyModels.ts';
import { compileRoutingTable } from '../../src/shared/utils/providerRouting.ts';
import { available, providers } from './providers.ts';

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

export function demoState(config: SanitizedProxyConfig = initialConfig): ProxyStateSnapshot {
    const { routes, conflicts } = compileRoutingTable(providers, config, false);
    return { providers, config, routes, conflicts };
}

// Демо не читает и не записывает файлы, не открывает сетевые соединения и не хранит логины и пароли.
export const demoFiles: FileTransfer = {
    sample: async () => JSON.stringify({ ...initialConfig, encryptedCredentials: true }),
    download: () => {}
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

export function createDemoBackend() {
    let config = initialConfig;
    let denied = false;
    let failSave = false;
    let failTest = false;
    function show() {
        proxyStore.publish({ ...demoState(config), loading: false, error: null, routableProviders: available });
    }
    return {
        show,
        reset(mode: 'normal' | 'conflict' | 'empty' | 'loading' | 'denied') {
            denied = mode === 'denied';
            failSave = false;
            failTest = false;
            proxyStore.cancelRefresh();
            config =
                mode === 'empty'
                    ? { ...initialConfig, profiles: [], providerBindings: {} }
                    : mode === 'conflict'
                      ? { ...initialConfig, providerBindings: { 'openai-hub': 'studio', 'deepseek-account': 'build' } }
                      : initialConfig;
            if (denied) proxyStore.publish({ error: 'proxyOwnerRequired' });
            else {
                show();
                if (mode === 'loading') proxyStore.publish({ loading: true });
            }
        },
        failNextSave() {
            failSave = true;
        },
        failNextTest() {
            failTest = true;
        },
        async request(url: string, init: RequestInit): Promise<Response> {
            if (denied) return new Response(null, { status: 403 });
            const body = JSON.parse(String(init.body ?? '{}'));
            switch (url.split('/').at(-1)) {
                case 'config':
                    if (failSave) {
                        failSave = false;
                        return new Response(null, { status: 503 });
                    }
                    config = sanitize(body, config);
                    break;
                case 'bind':
                    config = { ...config, providerBindings: { ...config.providerBindings, [body.providerId]: body.profileId } };
                    break;
                case 'test': {
                    const failed = failTest;
                    failTest = false;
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
                    break;
                default:
                    throw new Error('Unexpected demo operation');
            }
            return Response.json({ ok: true, ...demoState(config) });
        }
    };
}
