import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { Context } from '@deepseek-ai/cordis';
import { createAssistantMessage, createToolResultMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { AccountsRuntime } from '../src/host/accounts-runtime.ts';
import { localCatalog } from '../src/host/catalog.ts';
import { HubAdapter } from '../src/host/hub-adapter.ts';
import { credentialRefForAccount, ProviderRoute } from '../src/shared/constants/runtime.ts';

const accountId = 'synthetic-account';
const call = { type: 'function_call', id: 'fc_lookup', call_id: 'call_lookup', name: 'lookup' };
const message = { type: 'message', id: 'msg_answer', role: 'assistant' };
const completed = {
    type: 'response.completed',
    response: { status: 'completed', usage: { input_tokens: 12, output_tokens: 3, total_tokens: 15 } }
};

function toolEvents(args: string) {
    return [
        { type: 'response.output_item.added', output_index: 0, item: { ...call, arguments: '' } },
        { type: 'response.function_call_arguments.delta', output_index: 0, delta: args },
        { type: 'response.output_item.done', output_index: 0, item: { ...call, arguments: args } },
        completed
    ];
}

const textEvents = [
    { type: 'response.output_item.added', output_index: 0, item: { ...message, content: [] } },
    { type: 'response.output_text.delta', output_index: 0, delta: 'Found 42' },
    { type: 'response.output_item.done', output_index: 0, item: { ...message, content: [{ type: 'output_text', text: 'Found 42' }] } },
    completed
];

function sse(events: object[], cancel?: () => void) {
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
            if (!cancel) controller.close();
        },
        ...(cancel ? { cancel } : {})
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

function setup(...responses: Response[]) {
    const requests: Request[] = [];
    const fetchStub: typeof fetch = async (input, init) => {
        const request = new Request(input, init);
        const response = responses[requests.length];
        requests.push(request);
        if (!response || request.method !== 'POST' || request.url !== 'https://chatgpt.com/backend-api/codex/responses') {
            throw new Error('Unexpected Codex request');
        }
        return response;
    };
    vi.stubGlobal('fetch', fetchStub);
    vi.stubGlobal('WebSocket', undefined);
    const ctx = new Context();
    onTestFinished(() => ctx.fiber.dispose());
    const claim = JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } });
    const value = JSON.stringify({
        type: 'oauth',
        accountId,
        access: `test.${Buffer.from(claim).toString('base64')}.test`,
        refresh: 'unused',
        expires: Date.now() + 3_600_000
    });
    Object.defineProperty(ctx, 'credentials', { value: { resolve: async () => ({ value, source: 'synthetic' }) } });
    const model = localCatalog().find(item => item.compat?.supportsMidConvoSystemMessages && item.compat.supportsAdditionalTools);
    if (!model) throw new Error('No Codex model with additional_tools support');
    const logging = vi.fn<ConstructorParameters<typeof HubAdapter>[2]>().mockResolvedValue(true);
    const runtime = new AccountsRuntime(
        ctx,
        {
            accounts: [
                {
                    accountLabel: 'test',
                    authMethod: 'device-code',
                    credentialKey: credentialRefForAccount('device-code', accountId),
                    autoRefreshLimits: false,
                    models: [{ id: model.id, name: model.id, enabled: true }],
                    catalogLoaded: true,
                    catalogMetadata: []
                }
            ]
        },
        logging
    );
    const options: GenerateOptions = {
        provider: ProviderRoute,
        model: `test/${model.id}`,
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Look up x' }] }],
        tools: [
            { name: call.name, description: 'Look up a value', parameters: { type: 'object', properties: { key: { type: 'string' } } } }
        ]
    };
    return { adapter: new HubAdapter(ctx, runtime, logging), options, requests, model, logging };
}

async function collect(stream: AsyncIterable<StreamChunk>) {
    const chunks: StreamChunk[] = [];
    for await (const chunk of stream) chunks.push(chunk);
    return chunks;
}

async function payload(request: Request): Promise<object> {
    const body = new Uint8Array(await request.arrayBuffer());
    const bytes = request.headers.get('content-encoding') === 'zstd' ? zstdDecompressSync(body) : body;
    return JSON.parse(new TextDecoder().decode(bytes));
}

beforeEach(() => {
    const home = mkdtempSync(join(testTempDir(), 'dsh-hub-sse-'));
    vi.stubEnv('DSH_HOME', home);
    vi.stubEnv('DSH_PROFILE_DIR', '');
    vi.stubEnv('DSH_PROFILE_PATH', '');
    return () => rmSync(home, { recursive: true, force: true });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe('OpenAI Hub with the Codex SSE transport', () => {
    it.each([
        { account: 'test', title: 'preserves native tool IDs for the same account', callId: call.call_id },
        { account: 'other', title: 'sends the result without replaying an item ID from another account', callId: 'call_lookup_fc_lookup' }
    ])('$title', async ({ account, callId }) => {
        const args = '{"key":"x"}';
        const { adapter, options, requests, model } = setup(sse(toolEvents(args)), sse(textEvents));
        const first = await collect(adapter.stream(options));
        const end = first.find(chunk => chunk.type === 'block-end');
        const finish = first.at(-1);
        expect(first).toContainEqual(expect.objectContaining({ type: 'tool-call-delta', argumentsDelta: args }));
        expect(end?.block).toEqual({ type: 'tool-call', id: 'call_lookup|fc_lookup', name: call.name, arguments: args });
        expect(finish).toMatchObject({
            type: 'finish',
            reason: { kind: 'tool-calls' },
            replayState: { response: { provider: ProviderRoute, model: model.id } }
        });
        if (end?.block.type !== 'tool-call' || finish?.type !== 'finish') throw new Error('Missing tool call');

        const sourceModel = `${account}/${model.id}`;
        const assistant = createAssistantMessage({
            source: { provider: options.provider, model: sourceModel, replayState: finish.replayState },
            content: [end.block]
        });
        const result = createToolResultMessage({ callId: end.block.id, content: [{ type: 'text', text: '42' }], isError: false });
        const final = await collect(adapter.stream({ ...options, messages: [...options.messages, assistant, result] }));
        expect(assistant.source.model).toBe(sourceModel);
        expect(requests).toHaveLength(2);
        const [start, followUp] = await Promise.all(requests.map(payload));
        const input = [
            { type: 'additional_tools', tools: [{ type: 'function', name: call.name }] },
            { role: 'user', content: [{ type: 'input_text', text: 'Look up x' }] }
        ];
        expect(start).toMatchObject({ model: model.id, stream: true, input });
        expect(followUp).toMatchObject({
            model: model.id,
            input: [
                ...input,
                { type: call.type, name: call.name, call_id: callId, arguments: args },
                { type: 'function_call_output', call_id: callId, output: '42' }
            ]
        });
        if (sourceModel === options.model) expect(followUp).toHaveProperty('input.2.id', call.id);
        else expect(followUp).not.toHaveProperty('input.2.id');
        expect(final).toMatchObject([
            { type: 'block-start', blockType: 'text' },
            { type: 'text-delta', text: 'Found 42' },
            { type: 'block-end', block: { type: 'text', text: 'Found 42' } },
            { type: 'usage', usage: { inputTokens: 12, outputTokens: 3 } },
            { type: 'finish', reason: { kind: 'stop' } }
        ]);
    });

    it('cancels an open response after the first text delta', async () => {
        const cancel = vi.fn();
        const { adapter, options, requests } = setup(sse(textEvents.slice(0, 2), cancel));
        const controller = new AbortController();
        const stream = adapter.stream({ ...options, signal: controller.signal });
        const chunks: StreamChunk[] = [];
        for await (const chunk of stream) {
            chunks.push(chunk);
            if (chunk.type === 'text-delta') controller.abort();
        }
        expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED' } } });
        expect(requests).toHaveLength(1);
        expect(requests[0]?.signal.aborted).toBe(true);
        expect(cancel).toHaveBeenCalledOnce();
    });

    it('rejects malformed JSON without publishing a tool call or exposing provider details in the failure', async () => {
        const { adapter, options, requests, logging } = setup(sse(toolEvents('{"key":"private-detail"')));
        const chunks: StreamChunk[] = [];
        const consume = async () => {
            for await (const chunk of adapter.stream(options)) chunks.push(chunk);
        };
        const failure = { code: 'INVALID_TOOL_ARGUMENTS', message: 'OpenAI Hub request failed: model returned invalid tool arguments' };
        await expect(consume()).rejects.toMatchObject({ ...failure, failure });
        expect(logging).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'provider_request', phase: 'failed' }));
        expect(JSON.stringify(logging.mock.calls)).not.toContain('private-detail');
        expect(chunks.map(chunk => chunk.type)).toEqual(['block-start', 'tool-call-delta', 'usage']);
        expect(requests).toHaveLength(1);
    });
});
