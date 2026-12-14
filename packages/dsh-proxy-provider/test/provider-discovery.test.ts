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

function routing(ctx: ReturnType<typeof directory>['ctx'], providerBindings: Record<string, string | null>) {
    const save = vi.fn();
    const controller = createProviderProxyController({
        ctx,
        storagePath: 'memory-only',
        initialConfig: {
            profiles: ['one', 'two'].map(id => ({ id, name: id, protocol: 'http', host: `${id}.test`, port: 8080 })),
            providerBindings
        },
        masterKeyProvider: { getOrCreate: () => new Uint8Array(32) },
        configStorage: { load: (_path, config) => normalizeProxyConfig(config), save },
        dispatcherManager: { getDispatcher: async () => ({}), syncProfiles: async () => {}, closeAll: async () => {} }
    });
    return { controller, saved: save };
}

describe('RC1 provider discovery', () => {
    it('applies a legacy binding to the official card only until the short route is discovered', async () => {
        const { ctx, official, pi } = directory();
        ctx.llm.listConfigurableProviders.mockReturnValue([official]);
        const { controller, saved } = routing(ctx, { deepseek: 'one' });
        try {
            const initial = await controller.refreshRouting();
            expect(initial.routes).toEqual({ 'official.test': 'one' });
            expect(initial.config.providerBindings).toEqual({ deepseek: 'one' });
            expect(initial.providers.find(row => row.id === official.provider)?.bindingId).toBe('deepseek');
            expect(saved).not.toHaveBeenCalled();
            await controller.updateConfig({ ...initial.config, defaultTestUrl: 'https://probe.test' });
            expect(controller.exportConfig().providerBindings).toEqual({ deepseek: 'one' });
            saved.mockClear();
            ctx.llm.listConfigurableProviders.mockReturnValue([pi, official]);
            const separate = await controller.refreshRouting();
            expect(separate.routes).toEqual({ 'catalog.test': 'one' });
            await controller.updateConfig({ ...separate.config, defaultTestUrl: 'https://second.test' });
            expect(controller.exportConfig().providerBindings).toEqual({ deepseek: 'one' });
            saved.mockClear();
            ctx.llm.listConfigurableProviders.mockReturnValue([official]);
            expect((await controller.refreshRouting()).routes).toEqual({});
            expect(saved).not.toHaveBeenCalled();
            expect((await controller.bindProvider('deepseek-official', null)).config.providerBindings.deepseek).toBe('one');
        } finally {
            await controller.dispose();
        }
    });

    it('does not reinterpret an explicit Pi binding as a legacy alias after restart without Pi', async () => {
        const { ctx, official } = directory();
        const { controller } = routing(ctx, {});
        try {
            await controller.refreshRouting();
            await controller.bindProvider('deepseek', 'one');
            ctx.llm.listConfigurableProviders.mockReturnValue([official]);
            const { controller: restarted } = routing(ctx, controller.exportConfig().providerBindings);
            try {
                expect((await restarted.refreshRouting()).routes).toEqual({});
            } finally {
                await restarted.dispose();
            }
        } finally {
            await controller.dispose();
        }
    });

    it('honors explicit direct routing and does not revive a cleared legacy binding', async () => {
        const { ctx, official } = directory();
        ctx.llm.listConfigurableProviders.mockReturnValue([official]);
        const { controller } = routing(ctx, { deepseek: 'one', 'deepseek-official': null });
        try {
            const direct = await controller.refreshRouting();
            expect(direct.routes).toEqual({});
            await controller.updateConfig({ ...direct.config, providerBindings: { deepseek: 'one' } });
            expect((await controller.bindProvider('deepseek-official', null)).routes).toEqual({});
            expect((await controller.refreshRouting()).config.providerBindings).toEqual({});
        } finally {
            await controller.dispose();
        }
    });

    it('keeps the original DeepSeek Account priority even if RC1 lists the API first', async () => {
        const { ctx, official } = directory();
        const account = { ...official, provider: 'deepseek-account', settingsNs: 'account', defaultBaseURL: 'https://official.test' };
        ctx.llm.listConfigurableProviders.mockReturnValue([official, account]);
        const { controller } = routing(ctx, { 'deepseek-official': 'two', 'deepseek-account': 'one' });
        try {
            expect((await controller.refreshRouting()).routes).toEqual({ 'official.test': 'one' });
            ctx.llm.listConfigurableProviders.mockReturnValue([official]);
            expect((await controller.refreshRouting()).routes).toEqual({ 'official.test': 'two' });
        } finally {
            await controller.dispose();
        }
    });

    it('keeps the first active profile on a shared address when the directory order changes', async () => {
        const { ctx, work, entries } = directory();
        work.baseURL = 'https://personal.test/v1';
        const { controller } = routing(ctx, { personal: 'two', work: 'one' });
        try {
            const before = await controller.refreshRouting();
            expect(before.routes).toEqual({ 'personal.test': 'one' });
            ctx.llm.listConfigurableProviders.mockReturnValue(entries.toReversed());
            const reordered = await controller.refreshRouting();
            expect(reordered.providers[0]?.id).toBe('personal');
            expect(reordered.routes).toEqual(before.routes);
            expect(reordered.conflicts[0]?.appliedProfileId).toBe('one');
            const restarted = routing(ctx, { ...reordered.config.providerBindings });
            try {
                expect((await restarted.controller.refreshRouting()).routes).toEqual({ 'personal.test': 'two' });
                expect(restarted.saved).not.toHaveBeenCalled();
            } finally {
                await restarted.controller.dispose();
            }
            work.baseURL = 'https://changed.test';
            expect((await controller.refreshRouting()).routes).toEqual({ 'personal.test': 'two', 'changed.test': 'one' });
        } finally {
            await controller.dispose();
        }
    });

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
        const { controller, saved } = routing(ctx, { work: 'one', deepseek: 'one', 'deepseek-official': 'one' });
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
            expect(unbound.config.providerBindings).toEqual({ deepseek: 'one', work: 'one', 'deepseek-official': null });
            ctx.llm.listConfigurableProviders.mockReturnValue([official, second, first]);
            expect((await controller.refreshRouting()).routes).toEqual({ 'new.test': 'one' });
            ctx.llm.listConfigurableProviders.mockReturnValue([official, second, first, pi]);
            await controller.bindProvider('deepseek-official', 'one');
            const other = await controller.bindProvider('deepseek', null);
            expect(other.config.providerBindings).toEqual({ 'deepseek-official': 'one', work: 'one' });
        } finally {
            await controller.dispose();
        }
    });
});
