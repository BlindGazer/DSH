import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeProxyConfig } from '../src/host/services/configNormalizer.ts';
import { runWithProviderNetwork } from '../src/host/services/providerNetwork.ts';
import type { ProxyProfile } from '../src/shared/models/ProxyModels.ts';

const loader = '../src/host/services/undiciLoader.ts';

async function setup(providerBindings: Record<string, string> = { 'openai-hub': 'hub-proxy' }) {
    const proxyFetch = vi.fn<typeof fetch>();
    vi.resetModules();
    vi.doMock(loader, () => ({ loadUndici: async () => ({ fetch: proxyFetch }) }));
    const { createProviderProxyController } = await import('../src/host/services/controller.ts');
    const direct = vi.fn<typeof fetch>().mockResolvedValue(new Response('direct'));
    const fetchTarget = { fetch: direct as typeof fetch };
    const getDispatcher = vi.fn(async (profile: ProxyProfile) => ({ id: profile.id, close: async () => {} }));
    const controller = createProviderProxyController({
        fetchTarget,
        initialConfig: {
            profiles: [{ id: 'hub-proxy', name: 'Hub', protocol: 'socks5', host: 'proxy.test', port: 1080 }],
            providerBindings
        },
        configStorage: { load: (_path, config) => normalizeProxyConfig(config), save: () => {} },
        masterKeyProvider: { getOrCreate: () => new Uint8Array(32) },
        dispatcherManager: { getDispatcher, syncProfiles: async () => {}, closeAll: async () => {} }
    });
    controller.installFetchInterceptor();
    return { fetchTarget, direct, proxyFetch, controller, getDispatcher };
}

afterEach(() => {
    vi.doUnmock(loader);
    vi.resetModules();
});

describe('provider-scoped fetch', () => {
    it.each(['https://auth.openai.com/oauth/token', 'https://chatgpt.com/backend-api', 'https://other.test/path'])(
        'uses the Hub proxy for %s without affecting concurrent requests to the same URL',
        async url => {
            const { fetchTarget, direct, proxyFetch } = await setup();
            proxyFetch.mockResolvedValue(new Response('proxied'));
            const init = { method: 'POST', dispatcher: {} };
            await Promise.all([
                runWithProviderNetwork('openai-hub', async () => {
                    await Promise.resolve();
                    return fetchTarget.fetch(url, init);
                }),
                runWithProviderNetwork('openai-codex', () => fetchTarget.fetch(url)),
                fetchTarget.fetch(url)
            ]);
            expect(proxyFetch).toHaveBeenCalledExactlyOnceWith(url, {
                method: 'POST',
                dispatcher: expect.objectContaining({ id: 'hub-proxy' })
            });
            expect(direct).toHaveBeenCalledTimes(2);
        }
    );

    it('does not apply the Codex host route to Hub when Hub is direct', async () => {
        const { fetchTarget, direct, proxyFetch } = await setup({ 'openai-codex': 'hub-proxy' });
        proxyFetch.mockResolvedValue(new Response('proxied'));
        const url = 'https://auth.openai.com/oauth/token';
        await runWithProviderNetwork('openai-hub', () => fetchTarget.fetch(url));
        await fetchTarget.fetch(url);
        expect(direct).toHaveBeenCalledExactlyOnceWith(url, undefined);
        expect(proxyFetch).toHaveBeenCalledTimes(1);
    });

    it('does not recreate a disposed Hub dispatcher from a retained fetch reference', async () => {
        const { controller, fetchTarget, direct, getDispatcher } = await setup();
        const captured = fetchTarget.fetch;
        await controller.dispose();
        expect(fetchTarget.fetch).toBe(direct);
        await runWithProviderNetwork('openai-hub', () => captured('https://other.test'));
        expect(getDispatcher).not.toHaveBeenCalled();
        expect(direct).toHaveBeenCalledOnce();
    });

    it('never retries directly on proxy transport errors', async () => {
        const { fetchTarget, direct, proxyFetch } = await setup();
        proxyFetch.mockRejectedValue(new Error('proxy unavailable'));
        await expect(runWithProviderNetwork('openai-hub', () => fetchTarget.fetch('https://auth.openai.com/oauth/token'))).rejects.toThrow(
            'proxy unavailable'
        );
        expect(direct).not.toHaveBeenCalled();
    });
});
