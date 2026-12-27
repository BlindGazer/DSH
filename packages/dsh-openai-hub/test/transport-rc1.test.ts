import { readFileSync, realpathSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { zstdDecompressSync } from 'node:zlib';
import { ReasoningEffortId, type StreamChunk } from '@deepseek-ai/dsh-llm';
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import { createModels } from '@earendil-works/pi-ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderRoute } from '../src/shared/constants/runtime.ts';
import { entry, limits, mountHub, options, route, upstream } from './utils/tests/mocks/transport.ts';

afterEach(() => {
    vi.restoreAllMocks();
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
