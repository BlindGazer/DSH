import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { Context } from '@deepseek-ai/cordis';
import { createAssistantMessage, createToolResultMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm';
import type { DshLogger } from '@kalex/dsh-logger-core';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { AccountsRuntime } from '../src/host/accounts-runtime.ts';
import { localCatalog } from '../src/host/catalog.ts';
import { HubAdapter } from '../src/host/hub-adapter.ts';
import { createHubLogger } from '../src/host/logging.ts';
import { credentialRefForAccount, ProviderRoute } from '../src/shared/constants/runtime.ts';
import { OpenAIHubClientLogEventSchema } from '../src/shared/logging.ts';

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

    it('closes the diagnostic when the consumer stops reading early', async () => {
        const { adapter, options, logging } = setup(sse(textEvents));
        for await (const chunk of adapter.stream(options)) if (chunk.type === 'text-delta') break;
        expect(logging.mock.calls.at(-1)?.[0]).toMatchObject({ phase: 'stopped', requestId: logging.mock.calls[0]?.[0].requestId });
    });

    it('distinguishes a truncated Codex response from a local failure', async () => {
        const { adapter, options, logging } = setup(sse(textEvents.slice(0, 2)));
        await collect(adapter.stream(options));
        expect(logging.mock.calls.at(-1)?.[0]).toMatchObject({
            phase: 'failed',
            requestStage: 'stream',
            failureReason: 'stream_interrupted'
        });
    });

    it('returns the same provider failure without a logger and with a working or broken receiver', async () => {
        const original = 'Rejected accountId=omit';
        const { adapter, options, logging } = setup(
            ...Array.from({ length: 3 }, () => Response.json({ error: { message: original } }, { status: 400 }))
        );
        const record = vi.fn();
        for (const receiver of [
            undefined,
            { record },
            {
                record: () => {
                    throw new Error('receiver failed');
                }
            }
        ]) {
            logging.mockImplementation(createHubLogger(receiver));
            const chunks = await collect(adapter.stream(options));
            expect(chunks.at(-1)).toMatchObject({ reason: { kind: 'error', failure: { message: `OpenAI Hub: ${original}` } } });
        }
        expect(record).toHaveBeenCalledTimes(2);
        const failure = record.mock.calls.at(-1)?.[0];
        expect(failure.diagnostic.message).toBe(original);
        expect(JSON.stringify(failure.data)).not.toContain('omit');
    });

    it.each([
        [502, '<html>body-only</html>', 'HTTP 502 Bad Gateway'],
        [502, '', 'HTTP 502 Bad Gateway'],
        [400, '{"error":{"message":"OpenAI Hub: Already labeled"}}', 'Already labeled'],
        [400, '{"detail":"body-only"}', 'HTTP 400 Bad Request'],
        [400, 'body-only', 'HTTP 400 Bad Request'],
        [400, '{"error":{"message":"  "},"detail":"body-only"}', 'HTTP 400 Bad Request'],
        [429, '{"error":{"message":"Wait for quota"},"detail":"body-only"}', 'Wait for quota'],
        [400, '{"message":"Request rejected","detail":"body-only"}', 'Request rejected']
    ] as const)('reports the provider message or HTTP status for %i %s', async (status, body, expected) => {
        const { adapter, options, logging } = setup(new Response(body, { status, headers: { 'retry-after': '3' } }));
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({
            reason: { kind: 'error', failure: { message: `OpenAI Hub: ${expected}`, status, providerRetryAfterMs: 3000 } }
        });
        const failed = logging.mock.calls.at(-1)?.[0];
        expect(failed).toMatchObject({ phase: 'failed', httpStatus: status, message: expected });
        expect(JSON.stringify(failed)).not.toContain('body-only');
    });

    it.each(['{model} unavailable', '{"type":"error","message":"retry later"}'])('keeps an explicit SSE message: %s', async text => {
        const { adapter, options } = setup(sse([{ type: 'error', message: text, detail: 'body-only' }]));
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({ reason: { failure: { message: `OpenAI Hub: Codex error: ${text}` } } });
    });

    it('prefers an explicit nested SSE message to an empty outer one', async () => {
        const { adapter, options, logging } = setup(
            sse([{ type: 'error', message: '', error: { message: 'Failed upstream' }, detail: 'body-only' }])
        );
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({ reason: { failure: { message: 'OpenAI Hub: Codex error: Failed upstream' } } });
        expect(logging.mock.calls.at(-1)?.[0].message).toBe('Codex error: Failed upstream');
    });

    it('does not expose an SSE error event without a message or code', async () => {
        const { adapter, options, logging } = setup(sse([{ type: 'error', detail: 'body-only' }]));
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({ reason: { failure: { message: 'OpenAI Hub: Codex stream error' } } });
        expect(logging.mock.calls.at(-1)?.[0].message).toBe('Codex stream error');
    });

    it('keeps a response.failed description even when it matches a local parser prefix', async () => {
        const text = 'Invalid Codex SSE JSON: provider detail';
        const { adapter, options, logging } = setup(sse([{ type: 'response.failed', response: { error: { message: text } } }]));
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({ reason: { failure: { message: `OpenAI Hub: ${text}` } } });
        expect(logging.mock.calls.at(-1)?.[0].message).toBe(text);
    });

    it('does not quote malformed SSE data in a protocol failure', async () => {
        const { adapter, options, logging } = setup(
            new Response('data: body-only\n\n', { headers: { 'content-type': 'text/event-stream' } })
        );
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({ reason: { failure: { message: 'OpenAI Hub: Invalid Codex SSE JSON' } } });
        expect(logging.mock.calls.at(-1)?.[0].message).toBe('Invalid Codex SSE JSON');
    });

    it('records a socket reset after HTTP 200 without reading the stream twice', async () => {
        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                controller.error(new TypeError('terminated', { cause: Object.assign(new Error('private-host'), { code: 'ECONNRESET' }) }));
            }
        });
        const { adapter, options, logging } = setup(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
        await collect(adapter.stream(options));
        expect(logging.mock.calls.at(-1)?.[0]).toMatchObject({
            phase: 'failed',
            httpStatus: 200,
            requestStage: 'stream',
            networkError: 'ECONNRESET'
        });
        expect(logging.mock.calls.at(-1)?.[0].error).toMatchObject({
            stack: expect.stringContaining('terminated'),
            cause: { code: 'ECONNRESET', message: 'private-host' }
        });
    });

    it('keeps the actual HTTP status when Codex replaces the upstream error text', async () => {
        const { adapter, options, logging } = setup(
            Response.json({ error: { message: 'private-detail' } }, { status: 407, headers: { 'x-request-id': 'synthetic-85' } })
        );
        const chunks = await collect(adapter.stream(options));
        expect(chunks.at(-1)).toMatchObject({
            reason: { failure: { message: 'OpenAI Hub: private-detail', requestId: 'synthetic-85' } }
        });
        const started = logging.mock.calls[0]?.[0];
        expect(started?.requestId).toBeTruthy();
        expect(logging.mock.calls.at(-1)?.[0]).toMatchObject({
            phase: 'failed',
            requestId: started?.requestId,
            httpStatus: 407,
            requestStage: 'http_response',
            failureReason: 'proxy_auth_required'
        });
        const failed = logging.mock.calls.at(-1)?.[0];
        if (!failed) throw new Error('Missing failure');
        const record = vi.fn<DshLogger['record']>();
        await createHubLogger({ record })(failed);
        expect(record).toHaveBeenCalledWith(expect.objectContaining({ level: 'error', event: 'provider_request' }));
        const input = record.mock.calls[0]?.[0];
        expect(input).not.toHaveProperty('timestamp');
        expect(input?.data).not.toHaveProperty('timestamp');
        expect(OpenAIHubClientLogEventSchema.parse(input?.data)).toMatchObject({
            httpStatus: 407,
            requestId: started?.requestId
        });
        expect(input?.data).not.toHaveProperty('message');
        expect(input?.diagnostic?.message).toBe('private-detail');
    });

    it('keeps nested transport errors separate for concurrent streams of the same prepared call', async () => {
        const { adapter, options, logging } = setup();
        const prepared = await adapter.prepareCall(options.provider, options.model);
        const error = new TypeError('private-fetch', { cause: Object.assign(new Error('private-host'), { code: 'ECONNREFUSED' }) });
        vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValueOnce(error).mockResolvedValueOnce(sse(textEvents)));
        await Promise.all([collect(prepared.stream(options)), collect(prepared.stream(options))]);
        const events = logging.mock.calls.map(([event]) => event);
        const failed = events.find(event => event.phase === 'failed');
        const success = events.find(event => event.phase === 'completed');
        expect(failed).toMatchObject({
            requestStage: 'fetch',
            networkError: 'ECONNREFUSED',
            errorCauses: [
                { name: 'TypeError', code: 'other' },
                { name: 'Error', code: 'ECONNREFUSED' }
            ]
        });
        expect(success?.requestId).toBeTruthy();
        expect(success?.requestId).not.toBe(failed?.requestId);
        expect(success).not.toHaveProperty('networkError');
        expect(failed?.error).toBe(error);
        if (!failed) throw new Error('Missing failure');
        const record = vi.fn();
        await createHubLogger({ record })(failed);
        const forwarded = record.mock.calls[0]?.[0];
        expect(forwarded.diagnostic.error).toBe(error);
        expect(forwarded.data).not.toHaveProperty('error');
        expect(forwarded.data).not.toHaveProperty('message');
        expect(success).not.toHaveProperty('error');
    });

    it.each([
        ['{"key":"private-detail"', /Expected ',' or '}' after property value in JSON at position \d+/],
        ['private-detail', /invalid JSON/i],
        ['["private-detail"]', /must be a JSON object/]
    ] as const)('keeps the tool and parser reason without echoing %s', async (args, reason) => {
        const { adapter, options, requests, logging } = setup(sse(toolEvents(args)));
        const chunks: StreamChunk[] = [];
        const consume = async () => {
            for await (const chunk of adapter.stream(options)) chunks.push(chunk);
        };
        const failure = {
            code: 'INVALID_TOOL_ARGUMENTS',
            message: expect.stringMatching(/^OpenAI Hub: Tool call "lookup": [^\n]+$/)
        };
        await expect(consume()).rejects.toMatchObject({ ...failure, failure });
        expect(logging).toHaveBeenLastCalledWith(
            expect.objectContaining({
                event: 'provider_request',
                phase: 'failed',
                failureSource: 'exception',
                failureCode: 'INVALID_TOOL_ARGUMENTS',
                requestStage: 'stream',
                httpStatus: 200
            })
        );
        const failed = logging.mock.calls.at(-1)?.[0];
        expect(failed?.message).toMatch(reason);
        expect(failed?.error).toMatchObject({ message: failed?.message, code: 'INVALID_TOOL_ARGUMENTS' });
        expect(failed?.error?.stack).toContain('    at ');
        expect([failed?.message, failed?.error?.stack, JSON.stringify(failed)].join(' ')).not.toMatch(/private-detail|Received arguments/);
        expect(chunks.map(chunk => chunk.type)).toEqual(['block-start', 'tool-call-delta', 'usage']);
        expect(requests).toHaveLength(1);
    });
});
