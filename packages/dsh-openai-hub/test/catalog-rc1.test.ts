import { Context } from '@deepseek-ai/cordis';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { AccountsRuntime } from '../src/host/accounts-runtime.ts';
import { CATALOG_URL, localCatalog } from '../src/host/catalog.ts';
import { createHubLogger } from '../src/host/logging.ts';
import { createCodexProvider } from '../src/host/provider.ts';
import { UsageCache } from '../src/host/usage-cache.ts';
import { Config } from '../src/shared/accounts.ts';
import { credentialRefForAccount, PackageId } from '../src/shared/constants/runtime.ts';

const accountLabel = 'work';
const accountId = 'synthetic-account';
const registry = 'https://registry.npmjs.org/@openai%2fcodex/latest';
const extra = 'synthetic-account-only';

function catalogHost() {
    const ctx = new Context();
    const entry = { options: { name: PackageId } };
    let saved = Config.parse({
        accounts: [{ accountLabel, authMethod: 'device-code', credentialKey: credentialRefForAccount('device-code', accountId) }]
    });
    const edit = vi.fn(async (_entry: typeof entry, update: () => typeof saved) => {
        saved = Config.parse(update());
    });
    const value = JSON.stringify({ type: 'oauth', accountId, access: 'test', refresh: 'test', expires: Date.now() + 3600000 });
    Object.defineProperties(ctx, {
        credentials: { value: { resolve: async () => ({ value }) } },
        get: { value: (key: string) => (key === 'configEditor' ? { entries: () => [entry], edit } : undefined) },
        effect: { value: (setup: () => () => void) => onTestFinished(setup()) }
    });
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network request'));
    onTestFinished(() => fetch.mockRestore());
    function start() {
        return new AccountsRuntime(ctx, saved, createHubLogger(), new UsageCache(''));
    }
    return { start, edit, fetch };
}

describe('Hub catalog refresh on DSH 0.4', () => {
    it('resolves latest per request and keeps ordered, disabled choices through merge, restart and an empty response', async () => {
        const { start, fetch } = catalogHost();
        const runtime = start();
        const [first, second, ...others] = localCatalog();
        if (!first || !second) throw new Error('Expected two bundled Codex models');
        const choices = [
            { id: second.id, name: 'Disabled', enabled: false },
            { id: first.id, name: 'Primary', enabled: true },
            ...others.map(({ id }) => ({ id, name: id, enabled: true }))
        ];
        await runtime.saveModels({ accountLabel, models: choices });
        const limits = { context_window: 32100, max_output_tokens: 4500 };
        fetch
            .mockResolvedValueOnce(Response.json({ version: '1.2.3' }))
            .mockResolvedValueOnce(Response.json({ models: [{ slug: second.id }, { slug: extra, ...limits }, { slug: extra }] }))
            .mockResolvedValueOnce(Response.json({ version: '1.2.4' }))
            .mockResolvedValueOnce(Response.json({ models: [] }));

        const merged = await runtime.refreshCatalog({ accountLabel });
        const expected = [...choices, { id: extra, name: extra, enabled: true }];
        expect(merged.accounts[0]).toMatchObject({ catalogStatus: 'ready', models: expected });
        const restored = start();
        const { config, catalog } = restored.find(accountLabel);
        expect(config.models).toStrictEqual(expected);
        const available = createCodexProvider(catalog, config.models).getModels();
        expect(available.map(model => model.id)).toEqual(expected.filter(model => model.enabled).map(model => model.id));
        expect(available.find(model => model.id === extra)).toMatchObject({ contextWindow: 32100, maxTokens: 4500 });

        const empty = await restored.refreshCatalog({ accountLabel });
        expect(empty.accounts[0]).toMatchObject({ catalogStatus: 'ready', models: choices });
        expect(start().find(accountLabel).config.models).toStrictEqual(choices);
        expect(fetch.mock.calls.map(([url]) => url)).toEqual([
            registry,
            `${CATALOG_URL}?client_version=1.2.3`,
            registry,
            `${CATALOG_URL}?client_version=1.2.4`
        ]);
        for (const [url, options] of fetch.mock.calls) {
            if (url !== registry) continue;
            expect(options?.credentials).toBe('omit');
            expect(options?.headers).toBeUndefined();
        }
    });

    it.each(['registry', 'catalog'])('keeps the last saved account catalog when the %s is unavailable', async failure => {
        const { start, edit, fetch } = catalogHost();
        const runtime = start();
        fetch.mockResolvedValueOnce(Response.json({ version: '1.2.3' })).mockResolvedValueOnce(Response.json({ data: [{ id: extra }] }));
        const refreshed = await runtime.refreshCatalog({ accountLabel });
        expect(refreshed.accounts[0]?.catalogStatus).toBe('ready');
        const models = runtime
            .find(accountLabel)
            .config.models.map(model => (model.id === extra ? { ...model, name: 'Keep this choice', enabled: false } : model));
        await runtime.saveModels({ accountLabel, models });
        const previous = structuredClone(runtime.find(accountLabel).config);
        expect(previous.models).toContainEqual({ id: extra, name: 'Keep this choice', enabled: false });
        edit.mockClear();
        fetch.mockClear();
        if (failure === 'catalog') fetch.mockResolvedValueOnce(Response.json({ version: '1.2.4' }));
        fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));

        const failed = await runtime.refreshCatalog({ accountLabel });
        expect(failed.accounts[0]).toMatchObject({ catalogStatus: 'error', models: previous.models });
        expect(fetch).toHaveBeenCalledTimes(failure === 'catalog' ? 2 : 1);
        expect(edit).not.toHaveBeenCalled();
        expect(runtime.find(accountLabel).config).toStrictEqual(previous);
        expect(start().find(accountLabel).config).toStrictEqual(previous);
    });
});
