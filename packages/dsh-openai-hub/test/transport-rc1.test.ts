import { readFileSync, realpathSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { zstdDecompressSync } from 'node:zlib';
import { Context } from '@deepseek-ai/cordis';
import { type GenerateOptions, type LlmAdapter, ReasoningEffortId, type StreamChunk } from '@deepseek-ai/dsh-llm';
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import { createModels } from '@earendil-works/pi-ai';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type * as HubHost from '../src/host/index.ts';
import { Config } from '../src/shared/accounts.ts';
import { credentialRefForAccount, ProviderRoute } from '../src/shared/constants/runtime.ts';

const entry = new URL('../lib/index.js', import.meta.url);
const upstream = 'gpt-6.3-astra';
const route = `work/${upstream}`;
const limits = { contextWindow: 64000, maxTokens: 4096 };
const options: GenerateOptions = {
    provider: ProviderRoute,
    model: route,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Synthetic request' }] }],
    reasoningEffort: ReasoningEffortId('high'),
    maxTokens: 2048
};

function sse() {
    const item = { type: 'message', role: 'assistant', id: 'msg_test' };
    const events = [
        { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } },
        { type: 'response.output_text.delta', output_index: 0, delta: 'hello' },
        { type: 'response.output_text.delta', output_index: 0, delta: ' world' },
        { type: 'response.output_item.done', output_index: 0, item: { ...item, content: [{ type: 'output_text', text: 'hello world' }] } },
        { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 7, output_tokens: 2, total_tokens: 9 } } }
    ];
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
        headers: { 'content-type': 'text/event-stream' }
    });
}

async function mountHub() {
    const requests: Request[] = [];
    const fetch: typeof globalThis.fetch = async (url, init) => {
        const request = new Request(url, init);
        requests.push(request);
        if (request.method !== 'POST' || request.url !== 'https://chatgpt.com/backend-api/codex/responses') {
            throw new Error('Unexpected request');
        }
        return sse();
    };
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('WebSocket', undefined);
    const ctx = new Context();
    onTestFinished(() => ctx.fiber.dispose());
    const accountId = 'synthetic-account';
    const claim = JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } });
    const value = JSON.stringify({
        type: 'oauth',
        accountId,
        access: `test.${Buffer.from(claim).toString('base64')}.test`,
        refresh: 'unused',
        expires: Date.now() + 3600000
    });
    const adapters: LlmAdapter[] = [];
    ctx.provide('credentials', { resolve: async () => ({ value, source: 'synthetic' }) });
    ctx.provide('configEditor', {});
    ctx.provide('llm', {
        registerAdapter(routes: string[], adapter: LlmAdapter) {
            expect(routes).toEqual([ProviderRoute]);
            adapters.push(adapter);
        }
    });
    const host: typeof HubHost = await import(/* @vite-ignore */ entry.href);
    await ctx.plugin(
        host.OpenAICodexAuthService,
        Config.parse({
            accounts: [
                {
                    accountLabel: 'work',
                    credentialKey: credentialRefForAccount('device-code', accountId),
                    authMethod: 'device-code',
                    catalogLoaded: true,
                    models: [{ id: upstream, name: 'Example', enabled: true }],
                    catalogMetadata: [{ id: upstream, ...limits }]
                }
            ]
        })
    );
    const [adapter] = adapters;
    if (!adapter || adapters.length !== 1) throw new Error('Expected a single Hub adapter');
    return { adapter, requests };
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Hub production transport on DSH 0.4', () => {
    it('loads the same pi-ai package as the SDK and bundles only the model data', () => {
        const host = readFileSync(entry, 'utf8');
        expect(host).toMatch(/from ["']@deepseek-ai\/dsh-llm-pi-ai["']/);
        expect(host).toMatch(/from ["']@earendil-works\/pi-ai\/providers\/openai-codex["']/);
        expect(host).toContain(upstream);
        expect(host).not.toContain('@earendil-works/pi-ai/providers/openai-codex.models');
        const sdk = findPackageJSON('@deepseek-ai/dsh-llm-pi-ai', entry);
        const fromHub = findPackageJSON('@earendil-works/pi-ai', entry);
        if (!sdk || !fromHub) throw new Error('Missing Hub runtime dependencies');
        const fromSdk = findPackageJSON('@earendil-works/pi-ai', realpathSync(sdk));
        if (!fromSdk) throw new Error('Missing SDK transport');
        expect(realpathSync(fromHub)).toBe(realpathSync(fromSdk));
    });

    it('streams through the real SDK and preserves model limits separately from the requested output cap', async () => {
        const { adapter, requests } = await mountHub();
        const prepare = vi.spyOn(PiAiAdapter.prototype, 'prepareCall');
        // Наблюдаем за вызовом общего транспорта без замены реализации и без подмены адаптера DSH.
        const models: ReturnType<typeof createModels> = Object.getPrototypeOf(createModels());
        const send = vi.spyOn(models, 'streamSimple');
        const prepared = await adapter.prepareCall(ProviderRoute, route);
        expect(prepare).toHaveBeenCalledExactlyOnceWith(ProviderRoute, upstream, undefined);
        expect(prepared.model).toMatchObject({ id: route, context: { contextWindow: limits.contextWindow } });
        expect(prepared.model.defaultMaxTokens).toBeUndefined();
        expect(prepared.model.reasoning?.efforts.map(level => level.id)).toContain('high');
        const chunks: StreamChunk[] = [];
        for await (const chunk of prepared.stream(options)) chunks.push(chunk);
        expect(chunks).toMatchObject([
            { type: 'block-start', blockType: 'text' },
            { type: 'text-delta', text: 'hello' },
            { type: 'text-delta', text: ' world' },
            { type: 'block-end', block: { type: 'text', text: 'hello world' } },
            { type: 'usage', usage: { inputTokens: 7, outputTokens: 2 } },
            { type: 'finish', reason: { kind: 'stop' } }
        ]);
        expect(send).toHaveBeenCalledOnce();
        expect(send.mock.calls[0]?.[0]).toMatchObject({ id: upstream, ...limits });
        expect(send.mock.calls[0]?.[2]?.maxTokens).toBe(options.maxTokens);
        const [request] = requests;
        if (!request || requests.length !== 1) throw new Error('Expected one streaming request');
        const body = new Uint8Array(await request.arrayBuffer());
        const data = request.headers.get('content-encoding') === 'zstd' ? zstdDecompressSync(body) : body;
        expect(JSON.parse(new TextDecoder().decode(data))).toMatchObject({ model: upstream, stream: true, reasoning: { effort: 'high' } });
    });

    it('rejects an unsupported effort before opening the network', async () => {
        const { adapter, requests } = await mountHub();
        const model = await adapter.resolveModel(ProviderRoute, route);
        expect(model.reasoning?.efforts.map(level => level.id)).not.toContain('off');
        const stream = adapter.stream({ ...options, reasoningEffort: ReasoningEffortId('off') });
        await expect(stream[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: 'UNSUPPORTED_REASONING_EFFORT' });
        expect(requests).toHaveLength(0);
    });
});
