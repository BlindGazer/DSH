import { Context } from '@deepseek-ai/cordis';
import { type GenerateOptions, type LlmAdapter, ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import { createModels } from '@earendil-works/pi-ai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { expect, onTestFinished, vi } from 'vitest';
import type * as HubHost from '../../../../src/host/index.ts';
import { Config } from '../../../../src/shared/accounts.ts';
import { credentialRefForAccount, ProviderRoute } from '../../../../src/shared/constants/runtime.ts';

export const entry = new URL('../../../../lib/index.js', import.meta.url);
export const upstream = 'gpt-6.3-astra';
export const route = `work/${upstream}`;
export const limits = { contextWindow: 64000, maxTokens: 4096 };
export const accountId = 'synthetic-account';
export const codexId = 'synthetic-codex';
const prompt = 'Synthetic request';
const refresh = 'synthetic-refresh';
export const options: GenerateOptions = {
    provider: ProviderRoute,
    model: route,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    reasoningEffort: ReasoningEffortId('high'),
    maxTokens: 2048
};

export function token(id: string) {
    const claim = JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: id } });
    return `test.${Buffer.from(claim).toString('base64')}.test`;
}

function credential(id: string) {
    return { type: 'oauth', accountId: id, access: token(id), refresh, expires: Date.now() + 3600000 } as const;
}

export const privateMarkers = [accountId, codexId, token(accountId), token(codexId), refresh, prompt];

export async function streamCodex() {
    const provider = openaiCodexProvider();
    const models = createModels({
        credentials: {
            read: async id => (id === provider.id ? credential(codexId) : undefined),
            list: async () => [],
            modify: async () => undefined,
            delete: async () => {}
        },
        authContext: { env: async () => undefined, fileExists: async () => false }
    });
    models.setProvider(provider);
    const model = provider.getModels().find(candidate => candidate.id === upstream);
    if (!model) throw new Error('Missing Codex test model');
    const stream = models.streamSimple(
        model,
        { messages: [{ role: 'user', content: prompt, timestamp: Date.now() }] },
        { transport: 'sse', reasoning: 'high' }
    );
    return (await stream.result()).stopReason;
}

export async function streamHub(adapter: LlmAdapter) {
    for await (const chunk of adapter.stream(options)) {
        if (chunk.type === 'finish') return chunk.reason.kind;
    }
    throw new Error('Missing Hub finish');
}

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

export async function mountHub(prepare?: (ctx: Context) => Promise<void>) {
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
    onTestFinished(async () => {
        try {
            await ctx.fiber.dispose();
        } finally {
            vi.unstubAllGlobals();
        }
    });
    const value = JSON.stringify(credential(accountId));
    const adapters: LlmAdapter[] = [];
    ctx.provide('credentials', { resolve: async () => ({ value, source: 'synthetic' }) });
    ctx.provide('configEditor', {});
    ctx.provide('llm', {
        registerAdapter(routes: string[], adapter: LlmAdapter) {
            expect(routes).toEqual([ProviderRoute]);
            adapters.push(adapter);
        },
        listProviders: () => [
            { id: ProviderRoute, name: 'OpenAI Hub' },
            { id: 'openai-codex', name: 'OpenAI Codex' }
        ],
        listConfigurableProviders: () => []
    });
    await prepare?.(ctx);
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
