import { describe, expect, it, vi } from 'vitest';
import { normalizeProxyConfig } from '../src/host/services/configNormalizer.ts';
import { createProviderProxyController } from '../src/host/services/controller.ts';
import { discoverProviders } from '../src/host/services/providerDiscovery.ts';

function directory() {
    const pi = {
        provider: 'deepseek',
        displayName: 'DeepSeek',
        settingsNs: 'llm-pi-ai',
        settingsPath: ['providers', 'deepseek'],
        defaultBaseURL: 'https://catalog.test'
    };
    const official = { provider: 'deepseek-official', displayName: 'DeepSeek', settingsNs: 'official', settingsPath: [] };
    const first = { provider: 'work', displayName: 'Custom', declared: true, settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'work'] };
    const second = { ...first, provider: 'personal', settingsNs: 'personal-row', settingsPath: [] };
    const entries = [pi, official, first, second];
    const listConfigurableProviders = vi.fn(() => entries);
    const listProviders = vi.fn(() => [
        { id: 'work', name: 'Other name' },
        { id: 'openai-hub', name: 'Hub' }
    ]);
    const work = { baseURL: 'https://work.test:8443/private?marker=hidden', apiKeyEnv: 'FIRST_REF' };
    const documents = [
        { ns: 'official', value: { baseURL: 'https://official.test' } },
        { ns: 'llm-pi-ai', value: { providers: { work, personal: { baseURL: 'https://shadow.test' } } } },
        { ns: 'personal-row', value: { baseURL: 'https://personal.test' } },
        { ns: 'unrelated', value: { providers: { work: { baseURL: 'https://ignored.test' } } } }
    ];
    const read = vi.fn(() => documents);
    const ctx = { llm: { listConfigurableProviders, listProviders }, settings: { describe: read } };
    return { ctx, entries, work, read, pi, official, first, second };
}

describe('RC1 provider discovery', () => {
    it('joins by exact route, reads only advertised settings paths and exposes no raw URLs', () => {
        const { ctx, read } = directory();
        const rows = discoverProviders(ctx);
        expect(read).toHaveBeenCalledExactlyOnceWith({ redactSecrets: true });
        expect(rows.map(row => [row.id, row.name, row.settingsNs, row.hosts])).toEqual([
            ['deepseek', 'DeepSeek', 'llm-pi-ai', ['catalog.test']],
            ['deepseek-official', 'DeepSeek', 'official', ['official.test']],
            ['work', 'Custom', 'llm-pi-ai', ['work.test:8443']],
            ['personal', 'Custom', 'personal-row', ['personal.test']],
            ['openai-hub', 'Hub', '', []]
        ]);
        expect(rows.filter(row => row.custom).map(row => row.id)).toContain('work');
        expect(JSON.stringify(rows)).not.toMatch(/hidden|private|FIRST_REF|shadow|ignored/);
    });

    it('keeps independent bindings across reordering, key and endpoint changes, removal and restoration', async () => {
        const { ctx, work, entries, first, second, pi, official } = directory();
        const saved = vi.fn();
        const controller = createProviderProxyController({
            ctx,
            storagePath: 'memory-only',
            initialConfig: {
                profiles: [{ id: 'one', name: 'Proxy', protocol: 'http', host: 'proxy.test', port: 8080 }],
                providerBindings: { work: 'one', deepseek: 'one', 'deepseek-official': 'one' }
            },
            masterKeyProvider: { getOrCreate: () => new Uint8Array(32) },
            configStorage: { load: (_path, config) => normalizeProxyConfig(config), save: saved },
            dispatcherManager: { getDispatcher: async () => ({}), syncProfiles: async () => {}, closeAll: async () => {} }
        });
        try {
            const before = await controller.refreshRouting();
            expect(before.routes).toEqual({ 'catalog.test': 'one', 'official.test': 'one', 'work.test:8443': 'one' });
            work.apiKeyEnv = 'SECOND_REF';
            ctx.llm.listConfigurableProviders.mockReturnValue(entries.toReversed());
            const reordered = await controller.refreshRouting();
            expect(reordered.routes).toEqual(before.routes);
            expect(reordered.config).toEqual(before.config);
            work.baseURL = 'https://new.test/v1';
            expect((await controller.refreshRouting()).routes).toEqual({
                'catalog.test': 'one',
                'official.test': 'one',
                'new.test': 'one'
            });
            ctx.llm.listConfigurableProviders.mockReturnValue([official, second]);
            ctx.llm.listProviders.mockReturnValue([]);
            const removed = await controller.refreshRouting();
            expect(removed.providers.map(row => row.id)).toEqual(['deepseek-official', 'personal']);
            expect(removed.routes).toEqual({ 'official.test': 'one' });
            expect(removed.config).toEqual(before.config);
            expect(saved).not.toHaveBeenCalled();
            ctx.llm.listConfigurableProviders.mockReturnValue([official, second, first, pi]);
            const unbound = await controller.bindProvider('deepseek-official', null);
            expect(unbound.routes).toEqual({ 'catalog.test': 'one', 'new.test': 'one' });
            expect(unbound.config.providerBindings).toEqual({ deepseek: 'one', work: 'one' });
            await controller.bindProvider('deepseek-official', 'one');
            const other = await controller.bindProvider('deepseek', null);
            expect(other.config.providerBindings).toEqual({ 'deepseek-official': 'one', work: 'one' });
        } finally {
            await controller.dispose();
        }
    });
});
