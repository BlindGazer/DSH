import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeProxyConfig } from '../src/host/services/configNormalizer.ts';
import { createProviderProxyController } from '../src/host/services/controller.ts';
import { runWithProviderNetwork } from '../src/host/services/providerNetwork.ts';
import type { ProxyProfile } from '../src/shared/models/ProxyModels.ts';

const proxyFetch = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock('../src/host/services/undiciLoader.ts', () => ({ loadUndici: async () => ({ fetch: proxyFetch }) }));

function setup(providerBindings: Record<string, string> = { 'openai-hub': 'hub-proxy' }) {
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
    return { fetchTarget, direct, getDispatcher };
}

afterEach(() => proxyFetch.mockReset());

describe('provider-scoped fetch', () => {
    it.each(['https://auth.openai.com/oauth/token', 'https://chatgpt.com/backend-api', 'https://other.test/path'])(
        'uses the Hub proxy for %s without affecting concurrent requests to the same URL',
        async url => {
            const { fetchTarget, direct } = setup();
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
        const { fetchTarget, direct } = setup({ 'openai-codex': 'hub-proxy' });
        proxyFetch.mockResolvedValue(new Response('proxied'));
        const url = 'https://auth.openai.com/oauth/token';
        await runWithProviderNetwork('openai-hub', () => fetchTarget.fetch(url));
        await fetchTarget.fetch(url);
        expect(direct).toHaveBeenCalledExactlyOnceWith(url, undefined);
        expect(proxyFetch).toHaveBeenCalledTimes(1);
    });

    it('never retries directly on proxy transport errors', async () => {
        const { fetchTarget, direct } = setup();
        proxyFetch.mockRejectedValue(new Error('proxy unavailable'));
        await expect(runWithProviderNetwork('openai-hub', () => fetchTarget.fetch('https://auth.openai.com/oauth/token'))).rejects.toThrow(
            'proxy unavailable'
        );
        expect(direct).not.toHaveBeenCalled();
    });
});
