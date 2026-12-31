import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import {
    AttachmentError,
    AttachmentId,
    type AttachmentStore,
    type ImageAttachmentRef,
    ImageVariantId,
    isAttachmentError
} from '@deepseek-ai/dsh-attachment';
import type { CredentialRef } from '@deepseek-ai/dsh-credentials';
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import { type LlmAdapter, LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm';
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import type { AssistantMessage, AuthInteraction, Provider } from '@earendil-works/pi-ai';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { estimateTextAndImageContentTokens } from '@earendil-works/pi-ai/utils/estimate';
import type { DshLogRecord } from '@kalex/dsh-logger-core';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { currentNetworkProvider } from '../../dsh-proxy-provider/src/host/services/providerNetwork.ts';
import { testTempDir } from '../../test-temp.ts';
import { BrowserLoginError } from '../src/host/browser-login-error.ts';
import type * as CatalogModule from '../src/host/catalog.ts';
import type { OAuthCredential } from '../src/host/credentials.ts';
import { hubFetch } from '../src/host/network.ts';
import type { CodexModel } from '../src/host/provider.ts';
import type * as ResetModule from '../src/host/reset-credits.ts';
import type * as UsageModule from '../src/host/usage.ts';
import type { AccountConfig } from '../src/shared/accounts.ts';
import { credentialRefForAccount, PackageId, ProviderRoute, ServiceKey } from '../src/shared/constants/runtime.ts';
import type { OpenAIHubLogEvent } from '../src/shared/logging.ts';
import type { OpenAIHubRemote } from '../src/shared/remote.ts';

// В общем воркере соседние проверки используют настоящий каталог и транспорт pi-ai.
vi.hoisted(() => vi.resetModules());
const mocks = vi.hoisted(() => ({
    oauthLogin: vi.fn(),
    hostLog: vi.fn<(event: OpenAIHubLogEvent) => void>(),
    oauthRefresh: vi.fn(),
    usage: vi.fn(),
    resetCards: vi.fn(),
    createRedeemer: vi.fn<typeof ResetModule.createResetRedeemer>(),
    catalog: vi.fn<typeof CatalogModule.requestCatalog>(),
    providerStream: vi.fn<Provider<'openai-codex-responses'>['stream']>(),
    remote: { current: undefined as OpenAIHubRemote | undefined }
}));
const model = (id: string, name = id, provider = 'openai-codex'): CodexModel => ({
    id,
    name,
    api: 'openai-codex-responses',
    provider,
    baseUrl: 'https://chatgpt.com/backend-api/codex',
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: true,
    contextWindow: 128000,
    maxTokens: 8192
});
vi.mock('@earendil-works/pi-ai/providers/openai-codex.models', () => ({
    get OPENAI_CODEX_MODELS() {
        return { 'gpt-alpha': model('gpt-alpha'), 'gpt-beta': model('gpt-beta') };
    }
}));
vi.mock('@earendil-works/pi-ai/providers/openai-codex', () => ({
    openaiCodexProvider: () => ({
        id: 'openai-codex',
        name: 'OpenAI Codex',
        auth: { oauth: { login: mocks.oauthLogin, refresh: mocks.oauthRefresh } },
        getModels: () => [model('gpt-alpha')],
        stream: mocks.providerStream,
        streamSimple: mocks.providerStream
    })
}));
vi.mock('../src/host/browser-login.ts', () => ({ loginBrowser: mocks.oauthLogin }));
vi.mock(import('../src/host/usage.ts'), async original => ({ ...(await original()), requestCodexUsage: mocks.usage }));
vi.mock('../src/host/reset-credits.ts', () => ({
    createResetRedeemer: mocks.createRedeemer,
    requestResetCredits: mocks.resetCards
}));
vi.mock('../src/host/catalog.ts', async importOriginal => {
    const original = await importOriginal<typeof CatalogModule>();
    return { ...original, requestCatalog: mocks.catalog };
});
vi.mock(import('../src/host/logging.ts'), async original => {
    const { createHubLogger } = await original();
    return {
        createHubLogger(logger) {
            const log = createHubLogger(logger);
            return event => {
                mocks.hostLog(event);
                return log(event);
            };
        }
    };
});
vi.mock('../src/host/remote-service.ts', () => ({
    OpenAICodexRemoteService: class {
        readonly handlers: OpenAIHubRemote;

        constructor(_ctx: Context, handlers: OpenAIHubRemote) {
            this.handlers = handlers;
            mocks.remote.current = handlers;
        }

        snapshot() {
            return this.handlers.snapshot();
        }
    }
}));

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const assistantMessage: AssistantMessage = {
    role: 'assistant',
    content: [],
    api: 'openai-codex-responses',
    provider: ProviderRoute,
    model: 'gpt-alpha',
    usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    },
    stopReason: 'stop',
    timestamp: Date.now()
};
function deferred<T>() {
    return Promise.withResolvers<T>();
}
const oauth = (accountId: string, access = `access-${accountId}`) =>
    JSON.stringify({
        type: 'oauth',
        access,
        refresh: `refresh-${accountId}`,
        expires: Date.now() + 3_600_000,
        accountId
    });
const choice = (id: string, name = id, enabled = true) => ({ id, name, enabled });
const config = (
    label: string,
    accountId: string,
    authMethod: 'device-code' | 'browser-oauth' = 'device-code',
    models = [choice('gpt-alpha')]
): AccountConfig => ({
    accountLabel: label,
    authMethod,
    credentialKey: credentialRefForAccount(authMethod, accountId),
    autoRefreshLimits: false,
    models,
    catalogLoaded: true,
    catalogMetadata: []
});

type PluginConfig = { accounts: AccountConfig[] };
type EditRemount = (config: PluginConfig) => void | Promise<void>;
interface TestHost {
    readonly ctx: Context;
    readonly values: Map<string, string>;
    readonly calls: { resolved: string[]; set: string[]; unset: string[] };
    readonly updates: Array<{ accounts: AccountConfig[] }>;
    readonly adapters: LlmAdapter[];
    readonly dispose: () => void;
    readonly remountAfterConfigEdit: (handler: EditRemount) => void;
    readonly rejectNextConfigEdit: () => void;
}
function harness(
    seed: Record<string, string> = {},
    profileDir?: string,
    attachments?: Pick<AttachmentStore, 'readImageRequest' | 'isAttachmentError'>
): TestHost {
    const values = new Map(Object.entries(seed));
    const calls = { resolved: [] as string[], set: [] as string[], unset: [] as string[] };
    const profileEntry = { options: { name: PackageId }, config: {} as { accounts: AccountConfig[] } };
    const updates: PluginConfig[] = [];
    let remountAfterEdit: EditRemount | undefined;
    let rejectEdit = false;
    const editing = new AsyncLocalStorage<boolean>();
    const configEditor = {
        entries: () => [profileEntry],
        edit: async (_entry: typeof profileEntry, change: (current: PluginConfig, inherited: PluginConfig) => PluginConfig) => {
            if (editing.getStore()) throw new Error('HMR transactions cannot be nested');
            if (rejectEdit) {
                rejectEdit = false;
                throw new Error('Synthetic configuration write failure');
            }
            profileEntry.config = change(profileEntry.config, { accounts: [] });
            updates.push(structuredClone(profileEntry.config));
            await editing.run(true, () => remountAfterEdit?.(profileEntry.config));
        }
    };
    const adapters: LlmAdapter[] = [];
    const cleanups: Array<() => void> = [];
    const ctx = new Context();
    Object.defineProperties(ctx, {
        profileContext: { value: profileDir ? { dir: profileDir } : undefined },
        credentials: {
            value: {
                async resolve(ref: CredentialRef) {
                    calls.resolved.push(String(ref));
                    const value = values.get(String(ref));
                    return value ? { value, source: 'synthetic-test-store' } : undefined;
                },
                async set(ref: CredentialRef, value: string) {
                    calls.set.push(String(ref));
                    values.set(String(ref), value);
                },
                async unset(ref: CredentialRef) {
                    calls.unset.push(String(ref));
                    values.delete(String(ref));
                }
            }
        },
        llm: {
            value: {
                registerAdapter: (_routes: string[], adapter: LlmAdapter) => {
                    adapters.push(adapter);
                    return () => undefined;
                }
            }
        },
        logger: { value: { info: vi.fn(), error: vi.fn() } },
        effect: {
            value: (create: () => (() => void) | undefined) => {
                const cleanup = create();
                if (cleanup) cleanups.push(cleanup);
                return () => undefined;
            }
        },
        get: { value: (key: string) => (key === 'configEditor' ? configEditor : key === 'attachments' ? attachments : undefined) }
    });
    return {
        ctx,
        values,
        calls,
        updates,
        adapters,
        dispose: () => {
            for (const cleanup of cleanups.splice(0)) cleanup();
        },
        rejectNextConfigEdit: () => {
            rejectEdit = true;
        },
        remountAfterConfigEdit: handler => {
            remountAfterEdit = handler;
        }
    };
}
function remote(): OpenAIHubRemote {
    const handlers = mocks.remote.current;
    if (!handlers) throw new Error('OpenAI Hub remote handlers were not registered');
    return handlers;
}
async function mountWithLogger(host: TestHost, initial: PluginConfig) {
    const { OpenAICodexAuthService } = await import('../src/host/index.ts');
    const root = new Context();
    root.provide('llm', host.ctx.llm);
    root.provide('credentials', host.ctx.credentials);
    root.provide('configEditor', host.ctx.get('configEditor'));
    const bindings: DshLogRecord[][] = [];
    root.provide('dshLoggerService', {
        getLogger() {
            const received: DshLogRecord[] = [];
            bindings.push(received);
            return { record: (record: DshLogRecord) => received.push(record) };
        }
    });
    const fiber = await root.plugin(OpenAICodexAuthService, initial);
    onTestFinished(() => fiber.dispose());
    const reload = async (next: PluginConfig) => {
        await fiber.update(next, true);
    };
    host.remountAfterConfigEdit(reload);
    return { bindings, reload };
}
function registeredAdapter(host: TestHost): LlmAdapter {
    const adapter = host.adapters[0];
    if (!adapter) throw new Error('OpenAI Hub adapter was not registered');
    return adapter;
}
async function pendingUsageRequests(behavior: 'reject' | 'ignore' = 'reject') {
    const usage = await vi.importActual<typeof UsageModule>('../src/host/usage.ts');
    const resets = await vi.importActual<typeof ResetModule>('../src/host/reset-credits.ts');
    const summary = deferred<Response>();
    const cards = deferred<Response>();
    const signals: AbortSignal[] = [];
    const transport: typeof fetch = (url, init) => {
        const signal = init?.signal;
        if (!signal) throw new Error('Missing request signal');
        signals.push(signal);
        const pending = url === usage.CODEX_USAGE_URL ? summary : url === resets.RESET_CREDITS_URL ? cards : undefined;
        if (!pending) throw new Error('Unexpected URL');
        if (behavior === 'reject') signal.addEventListener('abort', () => pending.reject(signal.reason), { once: true });
        return pending.promise;
    };
    vi.stubGlobal('fetch', transport);
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    mocks.usage.mockImplementationOnce(usage.requestCodexUsage);
    mocks.resetCards.mockImplementationOnce(resets.requestResetCredits);
    return {
        signals,
        complete() {
            summary.resolve(Response.json({ credits: { has_credits: true, balance: '42' } }));
            cards.resolve(Response.json({ available_count: 3, credits: [] }));
        }
    };
}
let testHome: string;
beforeEach(() => {
    testHome = mkdtempSync(join(testTempDir(), 'dsh-hub-host-'));
    vi.stubEnv('DSH_HOME', join(testHome, 'data'));
    vi.stubEnv('DSH_PROFILE_DIR', '');
    vi.stubEnv('DSH_PROFILE_PATH', '');
    vi.clearAllMocks();
    mocks.remote.current = undefined;
    mocks.providerStream.mockImplementation(() => {
        const stream = createAssistantMessageEventStream();
        stream.push({ type: 'start', partial: assistantMessage });
        stream.push({ type: 'done', reason: 'stop', message: assistantMessage });
        stream.end(assistantMessage);
        return stream;
    });
    mocks.usage.mockResolvedValue({ limited: false, limits: [], credits: { hasCredits: false, unlimited: false, balance: '' } });
    mocks.resetCards.mockResolvedValue({ availableCount: 0, cards: [] });
    mocks.createRedeemer.mockImplementation(() => async () => 'reset' as const);
    mocks.catalog.mockResolvedValue([model('gpt-alpha'), model('gpt-beta')]);
});

afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(testHome, { recursive: true, force: true });
});

afterAll(() => {
    vi.doUnmock('@earendil-works/pi-ai/providers/openai-codex.models');
    vi.doUnmock('@earendil-works/pi-ai/providers/openai-codex');
    vi.doUnmock('../src/host/browser-login.ts');
    vi.doUnmock('../src/host/usage.ts');
    vi.doUnmock('../src/host/reset-credits.ts');
    vi.doUnmock('../src/host/catalog.ts');
    vi.doUnmock('../src/host/logging.ts');
    vi.doUnmock('../src/host/remote-service.ts');
    vi.resetModules();
});

describe('OpenAI Hub host integration', () => {
    it('starts without dsh-logger and never reads the uninjected property', async () => {
        const host = harness();
        Object.defineProperty(host.ctx, 'dshLogger', {
            get() {
                throw new Error('cannot get property "dshLogger" without inject');
            }
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        expect(() => new OpenAICodexAuthService(host.ctx, { accounts: [] })).not.toThrow();
        expect(OpenAICodexAuthService.inject).not.toContain('dshLogger');
        await expect(remote().snapshot()).resolves.toMatchObject({ accounts: [] });
        host.dispose();
    });

    it('rolls back deletion with the refreshed credential rather than a stale rotating token', async () => {
        const account = config('work', 'account-work');
        const expired: OAuthCredential = {
            type: 'oauth',
            access: 'old-access',
            refresh: 'old-refresh',
            expires: 0,
            accountId: 'account-work'
        };
        const fresh: OAuthCredential = { ...expired, access: 'new-access', refresh: 'new-refresh', expires: Date.now() + 3600000 };
        const host = harness({ [account.credentialKey]: JSON.stringify(expired) });
        const refresh = deferred<OAuthCredential>();
        mocks.oauthRefresh.mockImplementationOnce(async () => {
            await Promise.resolve();
            expect(currentNetworkProvider()).toBe(ProviderRoute);
            return refresh.promise;
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        const usage = remote().refreshUsage({ accountLabel: 'work' });
        await vi.waitFor(() => expect(mocks.oauthRefresh).toHaveBeenCalledOnce());
        host.rejectNextConfigEdit();
        const deletion = expect(remote().deleteAccount({ accountLabel: 'work' })).rejects.toThrow('OpenAI Hub operation failed');
        refresh.resolve(fresh);
        await usage;
        await deletion;
        expect(host.values.get(account.credentialKey)).toContain('new-refresh');
        expect((await remote().snapshot()).accounts[0]?.loggedIn).toBe(true);
    });
    it('restores the account credential when deleting its configuration fails', async () => {
        const account = config('work', 'account-work');
        const neighbor = config('other', 'account-other');
        const credential = oauth('account-work');
        const host = harness({ [account.credentialKey]: credential, [neighbor.credentialKey]: oauth('account-other') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account, neighbor] });
        host.rejectNextConfigEdit();
        await expect(remote().deleteAccount({ accountLabel: 'work' })).rejects.toThrow('OpenAI Hub operation failed');
        expect(host.values.get(account.credentialKey)).toBe(credential);
        expect((await remote().snapshot()).accounts.map(item => [item.accountLabel, item.loggedIn])).toEqual([
            ['work', true],
            ['other', true]
        ]);
        expect(host.updates).toHaveLength(0);
    });
    it('registers exactly one static route and parses empty account config', async () => {
        const host = harness();
        const { OpenAICodexAuthService, Config } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        expect(Config.parse(undefined)).toEqual({ accounts: [] });
        expect(host.adapters).toHaveLength(1);
        expect(registeredAdapter(host).providerInfo(ProviderRoute).id).toBe(ProviderRoute);
        expect(ProviderRoute).toBe('openai-hub');
        expect(host.ctx.get(ServiceKey)).toBeUndefined();
    });

    describe('RC1 image requests', () => {
        const route = 'work/gpt-alpha';
        const image: ImageAttachmentRef = {
            attachmentId: AttachmentId(`sha256:${'a'.repeat(64)}`),
            width: 4096,
            height: 2048,
            bytes: 3000000,
            mediaType: 'image/png'
        };
        const block = { type: 'image', attachment: image } as const;
        async function setupImages(maxBytes?: number) {
            const work = config('work', 'account-work');
            const readImageRequest = vi.fn<AttachmentStore['readImageRequest']>(async (attachment, target) => {
                const data = new Uint8Array(Math.min(attachment.bytes, target.maxImageBytes));
                return {
                    attachment,
                    variantId: ImageVariantId('preview'),
                    width: target.width,
                    height: target.height,
                    mediaType: 'image/png',
                    depth: 'uchar',
                    space: 'srgb',
                    hasAlpha: false,
                    bytes: data.byteLength,
                    data
                };
            });
            const host = harness({ [work.credentialKey]: oauth('account-work') }, undefined, { readImageRequest, isAttachmentError });
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
            onTestFinished(host.dispose);
            const selected: CodexModel = {
                ...model('gpt-alpha'),
                input: ['text', 'image'],
                ...(maxBytes !== undefined && { inputLimits: { images: { resize: { maxWidth: 1024, maxHeight: 320, maxBytes } } } })
            };
            mocks.catalog.mockResolvedValueOnce([selected]);
            await remote().refreshCatalog({ accountLabel: 'work' });
            const adapter = registeredAdapter(host);
            const send = async (count: number, attachment = image, extra?: ImageAttachmentRef) => {
                const content = Array.from({ length: count }, () => ({ ...block, attachment }));
                if (extra) content.push({ ...block, attachment: extra });
                const chunks: StreamChunk[] = [];
                for await (const chunk of adapter.stream({ provider: ProviderRoute, model: route, messages: [{ role: 'user', content }] }))
                    chunks.push(chunk);
                return chunks;
            };
            return { adapter, readImageRequest, send };
        }

        it('inherits stricter catalog limits, floors base64 groups and prices retained occurrences without reading files', async () => {
            const { adapter, readImageRequest, send } = await setupImages(400003);
            const target = adapter.imageRequestTarget(ProviderRoute, route, image);
            expect(target).toEqual({ width: 640, height: 320, maxImageBytes: 300000, imageTargetBytes: 300000 });
            const prices = adapter.imageRequestPricing(ProviderRoute, route)?.priceImages([block, block, { ...block, offloaded: true }]);
            expect(prices).toHaveLength(3);
            const perImage = estimateTextAndImageContentTokens([{ type: 'image', mimeType: 'image/png', data: '' }]);
            expect(prices?.reduce((total, item) => total + item.visualTokens, 0)).toBe(2 * perImage);
            expect(prices?.[0]?.text).toContain('640x320px');
            expect(prices?.[1]).toEqual(prices?.[0]);
            expect(prices?.[2]).toMatchObject({ visualTokens: 0, text: expect.stringContaining('omitted') });
            expect(adapter.imageRequestPricing(ProviderRoute, 'work/gpt-beta')?.priceImages([block])).toMatchObject([
                { visualTokens: 0, text: expect.stringContaining('text only') }
            ]);
            for (const retired of ['work/old', 'removed/gpt-alpha', 'legacy'])
                expect(adapter.imageRequestPricing(ProviderRoute, retired)).toBeUndefined();
            expect(readImageRequest).not.toHaveBeenCalled();
            const extra = { ...image, attachmentId: AttachmentId(`sha256:${'b'.repeat(64)}`), bytes: 7 };
            await send(2, image, extra);
            expect(readImageRequest).toHaveBeenCalledTimes(2);
            expect(readImageRequest).toHaveBeenCalledWith(image, target, expect.any(AbortSignal));
            expect(readImageRequest).toHaveBeenCalledWith(extra, target, expect.any(AbortSignal));
            const message = mocks.providerStream.mock.calls[0]?.[1].messages[0];
            if (message?.role !== 'user' || !Array.isArray(message.content)) throw new Error('Missing user images');
            expect(message.content.flatMap(item => (item.type === 'image' ? [item.data.length] : []))).toEqual([400000, 400000, 12]);
        });

        it('fits 20 MiB after encoding but rejects the next occurrence before transport', async () => {
            const { adapter, readImageRequest, send } = await setupImages();
            expect(adapter.imageRequestTarget(ProviderRoute, route, image)).toMatchObject({
                maxImageBytes: 786432,
                imageTargetBytes: 786432
            });
            await send(20);
            expect(readImageRequest).toHaveBeenCalledOnce();
            const message = mocks.providerStream.mock.calls[0]?.[1].messages[0];
            if (message?.role !== 'user' || !Array.isArray(message.content)) throw new Error('Missing user images');
            expect(message.content.reduce((sum, item) => (item.type === 'image' ? sum + item.data.length : sum), 0)).toBe(20 * 1024 * 1024);
            await expect(send(21)).rejects.toMatchObject({
                failure: {
                    code: 'IMAGE_OFFLOAD_REQUIRED',
                    offloadImages: 1,
                    message: expect.stringContaining('OpenAI Hub: pi-ai request images exceed the route image budget')
                }
            });
            await expect(send(51, { ...image, bytes: 7 })).rejects.toMatchObject({
                failure: { code: 'IMAGE_OFFLOAD_REQUIRED', offloadImages: 10 }
            });
            expect(mocks.providerStream).toHaveBeenCalledOnce();
        });

        it('passes the original image size diagnostic to chat and the optional receiver', async () => {
            const { readImageRequest, send } = await setupImages(4);
            readImageRequest.mockRejectedValueOnce(new AttachmentError('Too large: apiKey=omit', 'IMAGE_REQUEST_TOO_LARGE'));
            await expect(send(1)).rejects.toMatchObject({
                code: 'IMAGE_REQUEST_TOO_LARGE',
                message: 'OpenAI Hub: Too large: apiKey=omit'
            });
            expect(mocks.providerStream).not.toHaveBeenCalled();
            expect(mocks.hostLog.mock.calls.at(-1)?.[0]).toMatchObject({ message: 'Too large: apiKey=omit', error: expect.any(Error) });
        });
    });

    it('keeps per-account credentials isolated and routes resolve/prepare/stream to the upstream model', async () => {
        const work = config('work', 'account-work');
        const personal = config('personal', 'account-personal', 'browser-oauth', [choice('gpt-beta', 'Personal beta')]);
        const host = harness({ [work.credentialKey]: oauth('account-work'), [personal.credentialKey]: oauth('account-personal') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work, personal] });
        const snapshot = await remote().snapshot();
        expect(snapshot.accounts.map(account => [account.accountLabel, account.loggedIn])).toEqual([
            ['work', true],
            ['personal', true]
        ]);
        expect(JSON.stringify(snapshot)).not.toContain('access-account');
        expect(JSON.stringify(snapshot)).not.toContain('refresh-account');
        const adapter = registeredAdapter(host);
        expect(await adapter.listModels(ProviderRoute)).toEqual([
            { provider: ProviderRoute, id: 'work/gpt-alpha', name: 'work/gpt-alpha' },
            { provider: ProviderRoute, id: 'work/gpt-beta', name: 'work/gpt-beta' },
            { provider: ProviderRoute, id: 'personal/gpt-beta', name: 'personal/Personal beta' },
            { provider: ProviderRoute, id: 'personal/gpt-alpha', name: 'personal/gpt-alpha' }
        ]);
        await expect(adapter.resolveModel(ProviderRoute, 'personal/gpt-beta')).resolves.toMatchObject({
            provider: ProviderRoute,
            id: 'personal/gpt-beta'
        });
        const prepared = await adapter.prepareCall(ProviderRoute, 'personal/gpt-beta');
        expect(prepared.model).toMatchObject({ provider: ProviderRoute, id: 'personal/gpt-beta' });
        const stream = prepared.stream({
            provider: ProviderRoute,
            model: 'personal/gpt-beta',
            messages: [],
            signal: new AbortController().signal
        });
        for await (const chunk of stream) {
            const chunkType: StreamChunk['type'] = chunk.type;
            expect(chunkType).toBeDefined();
        }
        expect(mocks.providerStream.mock.calls.at(-1)?.[0]).toMatchObject({ id: 'gpt-beta', provider: ProviderRoute });
        expect(mocks.providerStream.mock.calls.at(-1)?.[2]).toMatchObject({ transport: 'sse', fetch: hubFetch });
        expect(currentNetworkProvider()).toBeUndefined();
        expect(host.calls.resolved).toContain(personal.credentialKey);
    });

    it.each([
        ['503 Upstream unavailable', 'SERVER'],
        ['Failed to extract accountId from token', 'PI_AI_ERROR'],
        ['Unsupported model for this plan', 'PI_AI_ERROR'],
        ['Rejected accountId=omit; token=omit', 'PI_AI_ERROR']
    ])('passes the original provider failure through (%s)', async (errorMessage, code) => {
        const work = config('work', 'account-work');
        const host = harness({ [work.credentialKey]: oauth('account-work') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        mocks.providerStream.mockImplementationOnce(() => {
            const stream = createAssistantMessageEventStream();
            const error = { ...assistantMessage, stopReason: 'error' as const, errorMessage };
            stream.push({ type: 'error', reason: 'error', error });
            stream.end(error);
            return stream;
        });

        const chunks: StreamChunk[] = [];
        for await (const chunk of registeredAdapter(host).stream({ provider: ProviderRoute, model: 'work/gpt-alpha', messages: [] })) {
            chunks.push(chunk);
        }

        expect(chunks.at(-1)).toMatchObject({
            type: 'finish',
            reason: { kind: 'error', failure: { code, message: `OpenAI Hub: ${errorMessage}` } }
        });
        const failure = mocks.hostLog.mock.calls.at(-1)?.[0];
        expect(failure).toMatchObject({
            event: 'provider_request',
            phase: 'failed',
            failureSource: 'finish',
            failureCode: code,
            message: errorMessage
        });
        if (code === 'SERVER') expect(failure?.httpStatus).toBe(503);
    });

    it.each([
        ['INVALID_TOOL_ARGUMENTS', true, 'model returned invalid tool arguments'],
        ['MALFORMED_RESPONSE', false, 'model returned an invalid response']
    ] as const)('preserves %s and the DSH retry decision without raw data', async (code, retry, description) => {
        const work = config('work', 'account-work');
        const host = harness({ [work.credentialKey]: oauth('account-work') });
        onTestFinished(host.dispose);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        const adapter = registeredAdapter(host);
        const policy = adapter.providerRetryPolicy(ProviderRoute);
        if (policy?.mode !== 'normal') throw new Error('Expected the default DSH retry policy');
        expect(policy.retryableCodes.includes(code)).toBe(retry);
        const original = PiAiAdapter.prototype.prepareCall;
        const spy = vi.spyOn(PiAiAdapter.prototype, 'prepareCall').mockImplementationOnce(async function (this: PiAiAdapter, ...args) {
            const prepared = await original.apply(this, args);
            return {
                ...prepared,
                async *stream() {
                    yield { type: 'finish', reason: { kind: 'error', failure: { code, message: 'private provider diagnostic' } } };
                }
            };
        });
        onTestFinished(() => spy.mockRestore());
        const chunks: StreamChunk[] = [];
        for await (const chunk of adapter.stream({ provider: ProviderRoute, model: 'work/gpt-alpha', messages: [] })) chunks.push(chunk);
        expect(chunks).toEqual([{ type: 'finish', reason: { kind: 'error', failure: { code, message: `OpenAI Hub: ${description}` } } }]);
        expect(mocks.hostLog.mock.calls.at(-1)?.[0].message).toBe(description);
        expect(spy).toHaveBeenCalledOnce();
    });

    it('retains the transport cause and code when replacing a protocol exception', async () => {
        const work = config('work', 'account-work');
        const host = harness({ [work.credentialKey]: oauth('account-work') });
        onTestFinished(host.dispose);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        const cause = Object.assign(new Error('connection lost'), { code: 'ECONNRESET' });
        const failure = new LlmError('body-only', 'MALFORMED_RESPONSE', { cause });
        const spy = vi.spyOn(PiAiAdapter.prototype, 'prepareCall').mockResolvedValueOnce({
            model: { provider: ProviderRoute, id: 'gpt-alpha', name: 'Alpha' },
            stream: () => {
                throw failure;
            }
        });
        onTestFinished(() => spy.mockRestore());
        const stream = registeredAdapter(host).stream({ provider: ProviderRoute, model: 'work/gpt-alpha', messages: [] });
        await expect(stream[Symbol.asyncIterator]().next()).rejects.toMatchObject({
            code: 'MALFORMED_RESPONSE',
            message: 'OpenAI Hub: model returned an invalid response'
        });
        const error = mocks.hostLog.mock.calls.at(-1)?.[0].error;
        expect(error).toMatchObject({ code: 'MALFORMED_RESPONSE', cause, message: 'model returned an invalid response' });
        expect(error?.stack).not.toContain('body-only');
    });

    it('keeps the sign-in error when credential resolution fails before streaming', async () => {
        const work = config('work', 'account-work');
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });

        const stream = registeredAdapter(host).stream({ provider: ProviderRoute, model: 'work/gpt-alpha', messages: [] });

        await expect(stream[Symbol.asyncIterator]().next()).rejects.toMatchObject({
            code: 'MISSING_CREDENTIAL',
            message: 'OpenAI Hub: account requires sign-in'
        });
    });

    it('persists renames without changing credential identity and removes only the selected account', async () => {
        const first = config('work', 'account-work');
        const neighbor = config('other', 'account-other');
        const host = harness({ [first.credentialKey]: oauth('account-work'), [neighbor.credentialKey]: oauth('account-other') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [first, neighbor] });
        await remote().updateAccount({ accountLabel: 'work', newLabel: 'renamed', autoRefreshLimits: true });
        const renamed = host.updates.at(-1)?.accounts[0];
        expect(renamed).toMatchObject({ accountLabel: 'renamed', credentialKey: first.credentialKey, autoRefreshLimits: true });
        const result = await remote().deleteAccount({ accountLabel: 'renamed' });
        expect(result.accounts.map(account => account.accountLabel)).toEqual(['other']);
        expect(host.calls.unset).toEqual([credentialRef(first.credentialKey)]);
        expect(host.values.has(neighbor.credentialKey)).toBe(true);
        await expect(registeredAdapter(host).resolveModel(ProviderRoute, 'renamed/gpt-alpha')).rejects.toThrow('Stale OpenAI Hub account');
    });

    it.each(['commit', 'rollback', 'reject'])('delivers one saveModels outcome to the active Cordis binding after %s', async mode => {
        const account = config('work', 'account-work', 'device-code', [choice('gpt-alpha'), choice('gpt-beta')]);
        const initial = { accounts: [account] };
        const host = harness();
        const { bindings, reload } = await mountWithLogger(host, initial);
        const saves = () => bindings.map(records => records.filter(record => record.event === 'models_save').map(record => record.data));
        const started = { phase: 'started', operation: 'saveModels', accountLabel: 'work' };
        let duringEdit: ReturnType<typeof saves> = [];
        host.remountAfterConfigEdit(async next => {
            await reload(next);
            duringEdit = saves();
            if (mode === 'rollback') {
                await reload(initial);
                throw new Error('Rejected reconciliation');
            }
        });
        if (mode === 'reject') host.rejectNextConfigEdit();
        const models = [choice('gpt-alpha', 'Friendly'), choice('gpt-beta')];
        const result = remote().saveModels({ accountLabel: 'work', models });
        if (mode === 'commit') await expect(result).resolves.toMatchObject({ accounts: [{ models }] });
        else await expect(result).rejects.toThrow('OpenAI Hub operation failed');
        expect((await remote().snapshot()).accounts[0]?.models).toEqual(mode === 'commit' ? models : account.models);
        if (mode !== 'reject') expect(duringEdit).toMatchObject([[started], []]);
        const outcome = { ...started, phase: mode === 'commit' ? 'completed' : 'failed' };
        expect(mocks.hostLog.mock.calls.flat().filter(event => event.event === 'models_save')).toMatchObject([started, outcome]);
        expect(saves()).toMatchObject(
            mode === 'reject' ? [[started, outcome]] : mode === 'rollback' ? [[started], [], [outcome]] : [[started], [outcome]]
        );
    });

    it('returns renamed and remaining-account views when config edits remount Host', async () => {
        const first = config('work', 'account-work');
        const neighbor = config('neighbor', 'neighbor-account');
        const host = harness({ [first.credentialKey]: oauth('account-work'), [neighbor.credentialKey]: oauth('neighbor-account') });
        const { bindings } = await mountWithLogger(host, { accounts: [first, neighbor] });

        const renamed = await remote().updateAccount({ accountLabel: 'work', newLabel: 'renamed', autoRefreshLimits: true });
        expect(renamed.accounts.map(account => account.accountLabel)).toEqual(['renamed', 'neighbor']);
        expect(renamed.accounts[0]).toMatchObject({ accountLabel: 'renamed', autoRefreshLimits: true });

        const afterDelete = await remote().deleteAccount({ accountLabel: 'renamed' });
        expect(afterDelete.accounts.map(account => account.accountLabel)).toEqual(['neighbor']);
        expect((await remote().snapshot()).accounts.map(account => account.accountLabel)).toEqual(['neighbor']);
        expect(bindings.map(rows => rows.filter(row => row.event.startsWith('account_')).map(row => row.data))).toMatchObject([
            [{ operation: 'updateAccount', phase: 'started' }],
            [
                { operation: 'updateAccount', phase: 'completed' },
                { operation: 'deleteAccount', phase: 'started' }
            ],
            [{ operation: 'deleteAccount', phase: 'completed' }]
        ]);
    });

    it('returns committed catalog results when config edit remounts Host', async () => {
        const account = config('work', 'account-work', 'device-code', [choice('gpt-alpha', 'Friendly')]);
        const host = harness({ [account.credentialKey]: oauth('account-work') });
        const { requestCatalog } = await vi.importActual<typeof CatalogModule>('../src/host/catalog.ts');
        const transport = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(Response.json({ version: '1.2.3' }))
            .mockResolvedValueOnce(Response.json({ models: [{ slug: 'gpt-beta' }] }));
        mocks.catalog.mockImplementationOnce((credential, _fetch, report) => requestCatalog(credential, transport, report));
        const { bindings } = await mountWithLogger(host, { accounts: [account] });

        const refreshed = await remote().refreshCatalog({ accountLabel: 'work' });
        expect(refreshed.accounts).toHaveLength(1);
        expect(refreshed.accounts[0]).toMatchObject({ accountLabel: 'work', catalogStatus: 'ready' });
        expect(refreshed.accounts[0]?.models).toEqual([choice('gpt-alpha', 'Friendly'), choice('gpt-beta')]);
        expect((await remote().snapshot()).accounts[0]?.models).toEqual([choice('gpt-alpha', 'Friendly'), choice('gpt-beta')]);
        expect(bindings.map(rows => rows.filter(row => row.event === 'catalog_refresh').map(row => row.data))).toMatchObject([
            [
                { operation: 'refreshCatalog', phase: 'started' },
                { phase: 'started' },
                { operation: 'refreshCatalog', phase: 'response_received', httpStatus: 200 }
            ],
            [{ phase: 'completed' }, { operation: 'refreshCatalog', phase: 'completed' }]
        ]);
        expect(
            mocks.hostLog.mock.calls.flat().filter(event => event.operation === 'refreshCatalog' && event.phase === 'completed')
        ).toHaveLength(1);
    });

    it.each([
        ['', 'requiredLabel'],
        ['a'.repeat(33), 'longLabel'],
        ['2work', 'labelStart'],
        ['a_b', 'labelCharacters'],
        ['home', 'duplicateLabel']
    ])('rejects provider ID %s and a duplicate name together before any write', async (label, reason) => {
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [config('work', 'work'), config('home', 'home')] });
        const before = await remote().snapshot();
        const expected = { accountLabel: reason, displayName: 'duplicateName' };
        const login = await remote().startLogin({ accountLabel: label, displayName: ' home ', authMethod: 'device-code' });
        expect(login.loginErrors).toEqual(expected);
        const update = await remote().updateAccount({
            accountLabel: 'work',
            newLabel: label,
            displayName: 'home',
            autoRefreshLimits: true
        });
        expect(update.accountErrors).toEqual(expected);
        expect(await remote().snapshot()).toEqual(before);
        expect(host.updates).toHaveLength(0);
        expect(host.calls.set).toHaveLength(0);
        expect(mocks.oauthLogin).not.toHaveBeenCalled();
    });

    it('rejects conflicting names and labels before login or update, including fallback names', async () => {
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        const work = { ...config('work', 'work'), displayName: 'team' };
        void new OpenAICodexAuthService(host.ctx, { accounts: [work, config('home', 'home')] });
        const before = await remote().snapshot();
        expect(host.updates).toHaveLength(0);
        const login = await remote().startLogin({ accountLabel: 'team', authMethod: 'device-code' });
        expect(login.loginErrors).toEqual({ displayName: 'duplicateName' });
        expect(mocks.oauthLogin).not.toHaveBeenCalled();
        const rejected = await remote().updateAccount({
            accountLabel: 'work',
            newLabel: 'home',
            displayName: ' home ',
            autoRefreshLimits: true
        });
        expect(rejected.accountErrors).toEqual({ displayName: 'duplicateName', accountLabel: 'duplicateLabel' });
        expect(await remote().snapshot()).toEqual(before);
        expect(host.updates).toHaveLength(0);
        expect(host.calls.set).toHaveLength(0);

        const change = { accountLabel: 'work', newLabel: 'work', autoRefreshLimits: true };
        await remote().updateAccount(change);
        expect(host.updates[0]?.accounts[0]).toMatchObject({ displayName: 'team', credentialKey: work.credentialKey });
        await remote().updateAccount({ ...change, displayName: '  ' });
        expect(host.updates[1]?.accounts[0]).not.toHaveProperty('displayName');
    });

    it('rechecks the name after OAuth before writing credentials', async () => {
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [config('work', 'work')] });
        const grant = deferred<OAuthCredential>();
        mocks.oauthLogin.mockImplementationOnce(async interaction => {
            interaction.notify({ type: 'device_code', userCode: 'TEST-CODE', verificationUri: 'https://auth.openai.com/codex/device' });
            return grant.promise;
        });
        await remote().startLogin({ accountLabel: 'home', displayName: 'Office', authMethod: 'device-code' });
        await remote().updateAccount({ accountLabel: 'work', newLabel: 'work', displayName: ' Office ', autoRefreshLimits: false });
        grant.resolve({ type: 'oauth', access: 'test', refresh: 'test', expires: Date.now() + 3600000, accountId: 'home' });
        await vi.waitFor(async () => expect((await remote().snapshot()).loginErrors).toEqual({ displayName: 'duplicateName' }));
        expect(host.calls.set).toHaveLength(0);
        expect(host.updates).toHaveLength(1);
        expect(host.updates[0]?.accounts[0]?.displayName).toBe('Office');
    });

    it('returns the newly saved account from OAuth login across config remount', async () => {
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        host.remountAfterConfigEdit(nextConfig => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, nextConfig);
        });
        const pendingGrant = deferred<OAuthCredential>();
        mocks.oauthLogin.mockImplementationOnce(async interaction => {
            await Promise.resolve();
            expect(currentNetworkProvider()).toBe(ProviderRoute);
            interaction.notify({ type: 'device_code', userCode: 'TEST-CODE', verificationUri: 'https://auth.openai.com/codex/device' });
            return pendingGrant.promise;
        });

        const waiting = await remote().startLogin({ accountLabel: 'new-account', displayName: ' Home Office ', authMethod: 'device-code' });
        expect(waiting.status).toBe('waiting');
        pendingGrant.resolve({
            type: 'oauth',
            access: 'remount-access',
            refresh: 'remount-refresh',
            expires: Date.now() + 3_600_000,
            accountId: 'remount-account'
        });
        await vi.waitFor(async () => expect((await remote().snapshot()).status).toBe('done'));
        const result = await remote().snapshot();
        expect(result.accounts).toHaveLength(1);
        expect(result.accounts[0]).toMatchObject({
            accountLabel: 'new-account',
            displayName: 'Home Office',
            loggedIn: true,
            autoRefreshLimits: true
        });
        expect(result.accounts.map(account => account.accountLabel)).toEqual(['new-account']);
    });

    it.each(['browser-oauth', 'device-code'] as const)(
        'rejects reconnecting the same ChatGPT account via %s before writing',
        async authMethod => {
            const account = config('work', 'same-account', authMethod);
            const host = harness({ [account.credentialKey]: oauth('same-account') });
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
            mocks.oauthLogin.mockResolvedValueOnce({
                type: 'oauth',
                access: 'synthetic-access',
                refresh: 'synthetic-refresh',
                expires: Date.now() + 3_600_000,
                accountId: 'same-account'
            });

            const result = await remote().startLogin({ accountLabel: 'other', authMethod });

            expect(result).toMatchObject({ status: 'error', error: 'account_already_connected', retryAvailable: false });
            expect(result.accounts.map(entry => entry.accountLabel)).toEqual(['work']);
            expect(host.calls.set).toHaveLength(0);
            expect(host.updates).toHaveLength(0);
        }
    );

    it('reauthenticates an existing account without resetting its settings', async () => {
        const savedChoices = [choice('gpt-alpha', 'Preferred model', false), choice('retired-model', 'Retired'), choice('gpt-beta')];
        const account = { ...config('work', 'old-account', 'device-code', savedChoices), displayName: 'Office' };
        account.autoRefreshLimits = true;
        account.catalogMetadata = [{ id: 'gpt-alpha', contextWindow: 128000, maxTokens: 8192 }];
        mocks.catalog.mockRejectedValue(new Error('synthetic catalog failure'));
        const host = harness({ [account.credentialKey]: oauth('old-account') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        await expect(remote().startLogin({ accountLabel: 'work', authMethod: 'device-code' })).resolves.toMatchObject({
            loginErrors: { accountLabel: 'duplicateLabel' }
        });
        expect(mocks.oauthLogin).not.toHaveBeenCalled();
        mocks.oauthLogin.mockResolvedValueOnce({
            type: 'oauth',
            access: 'reauthenticated-access',
            refresh: 'reauthenticated-refresh',
            expires: Date.now() + 3_600_000,
            accountId: 'new-account'
        });

        const result = await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        const saved = host.updates[0]?.accounts[0];
        const newCredentialKey = credentialRefForAccount('device-code', 'new-account');
        expect(result.accounts[0]).toMatchObject({
            accountLabel: 'work',
            loggedIn: true,
            autoRefreshLimits: true
        });
        expect(result.accounts[0]?.displayName).toBe('Office');
        expect(saved?.displayName).toBe('Office');
        expect(result.accounts[0]?.models).toEqual(expect.arrayContaining(savedChoices));
        expect(saved).toMatchObject({
            accountLabel: 'work',
            autoRefreshLimits: true,
            models: savedChoices,
            catalogMetadata: [{ id: 'gpt-alpha', contextWindow: 128000, maxTokens: 8192 }],
            credentialKey: newCredentialKey
        });
        expect(host.values.has(newCredentialKey)).toBe(true);
        expect(host.values.has(account.credentialKey)).toBe(false);
    });

    it('cancels reauthentication without replacing the existing account credential', async () => {
        const account = config('work', 'old-account');
        const oldCredential = oauth('old-account');
        const host = harness({ [account.credentialKey]: oldCredential });
        const pendingGrant = deferred<OAuthCredential>();
        let loginSignal: AbortSignal | undefined;
        mocks.oauthLogin.mockImplementation(async interaction => {
            loginSignal = interaction.signal;
            interaction.notify({ type: 'device_code', userCode: 'TEST-CODE', verificationUri: 'https://auth.openai.com/codex/device' });
            return pendingGrant.promise;
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });

        const waiting = await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        expect(waiting.status).toBe('waiting');
        const cancelled = await remote().cancelLogin();
        expect(cancelled.status).toBe('idle');
        expect(loginSignal?.aborted).toBe(true);
        pendingGrant.resolve({
            type: 'oauth',
            access: 'late-access',
            refresh: 'late-refresh',
            expires: Date.now() + 3_600_000,
            accountId: 'new-account'
        });
        await tick();

        expect(host.values.get(account.credentialKey)).toBe(oldCredential);
        expect(host.values.has(credentialRefForAccount('device-code', 'new-account'))).toBe(false);
        expect(host.updates).toEqual([]);
        expect((await remote().snapshot()).accounts[0]).toMatchObject({ accountLabel: 'work', loggedIn: true });
    });

    it('restores an existing target credential when reauthentication is cancelled during config persistence', async () => {
        const account = config('work', 'old-account');
        const oldCredential = oauth('old-account');
        const targetKey = credentialRefForAccount('device-code', 'new-account');
        const targetCredential = oauth('new-account');
        const other = config('other', 'other-id');
        const host = harness({
            [account.credentialKey]: oldCredential,
            [targetKey]: targetCredential,
            [other.credentialKey]: oauth('other-id')
        });
        const persistGate = deferred<void>();
        let editCount = 0;
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account, other] });
        host.remountAfterConfigEdit(async nextConfig => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, nextConfig);
            if (editCount++ === 0) await persistGate.promise;
        });
        mocks.oauthLogin.mockResolvedValueOnce({
            type: 'oauth',
            access: 'replacement-access',
            refresh: 'replacement-refresh',
            expires: Date.now() + 3_600_000,
            accountId: 'new-account'
        });

        const pending = await pendingUsageRequests();
        const refresh = remote().refreshUsage({ accountLabel: 'other' });
        await tick();
        const signIn = remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        await vi.waitFor(() => expect(host.updates).toHaveLength(1));
        const cancellation = remote().cancelLogin();
        persistGate.resolve();
        const cancelled = await signIn;
        expect((await cancellation).status).toBe('idle');

        expect(cancelled.status).toBe('idle');
        expect(host.updates).toHaveLength(2);
        expect(host.updates[1]?.accounts[0]).toMatchObject({ accountLabel: 'work', credentialKey: account.credentialKey });
        expect(host.values.get(account.credentialKey)).toBe(oldCredential);
        expect(host.values.get(targetKey)).toBe(targetCredential);
        pending.complete();
        expect((await refresh).accounts[1]?.usageCredits).toBe('42');
    });

    it('preserves the committed credential when cancellation config rollback fails', async () => {
        const account = config('work', 'old-account');
        const oldCredential = oauth('old-account');
        const targetKey = credentialRefForAccount('device-code', 'new-account');
        const targetCredential = oauth('new-account');
        const host = harness({ [account.credentialKey]: oldCredential, [targetKey]: targetCredential });
        const persistGate = deferred<void>();
        let editCount = 0;
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        host.remountAfterConfigEdit(async nextConfig => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, nextConfig);
            if (editCount++ === 0) await persistGate.promise;
        });
        mocks.oauthLogin.mockResolvedValueOnce({
            type: 'oauth',
            access: 'replacement-access',
            refresh: 'replacement-refresh',
            expires: Date.now() + 3_600_000,
            accountId: 'new-account'
        });

        const signIn = remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        await vi.waitFor(() => expect(host.updates).toHaveLength(1));
        const cancellation = remote().cancelLogin();
        host.rejectNextConfigEdit();
        persistGate.resolve();
        const cancelled = await signIn;
        expect(await cancellation).toMatchObject({ status: 'error', error: cancelled.error });

        expect(cancelled.status).toBe('error');
        expect(cancelled.error).toContain('could not be cancelled completely');
        expect(host.updates).toHaveLength(1);
        expect(host.updates[0]?.accounts[0]).toMatchObject({ accountLabel: 'work', credentialKey: targetKey });
        expect(host.values.get(account.credentialKey)).toBe(oldCredential);
        expect(host.values.get(targetKey)).not.toBe(targetCredential);
        expect((await remote().snapshot()).accounts[0]).toMatchObject({ accountLabel: 'work', loggedIn: true });
    });

    it('persists the first remote catalog outside the login HMR transaction and shares a concurrent refresh', async () => {
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        host.remountAfterConfigEdit(next => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
        });
        const catalog = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(catalog.promise);
        mocks.oauthLogin.mockResolvedValueOnce({
            type: 'oauth',
            access: 'test',
            refresh: 'test',
            expires: Date.now() + 3600000,
            accountId: 'work'
        });
        await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code' });
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1));
        const refresh = remote().refreshCatalog({ accountLabel: 'work' });
        catalog.resolve([model('gpt-6.3-astra')]);
        expect((await refresh).accounts[0]?.catalogStatus).toBe('ready');
        expect(mocks.catalog).toHaveBeenCalledTimes(1);
        expect(host.updates).toHaveLength(2);
        expect(host.updates[1]?.accounts[0]?.catalogLoaded).toBe(true);
        expect((await remote().snapshot()).accounts[0]?.models).toContainEqual(choice('gpt-6.3-astra'));
    });

    it.each(['before remount', 'after remount', 'saved catalog'] as const)(
        'keeps one Home catalog while saving Work (%s)',
        async timing => {
            const home = { ...config('home', 'home'), catalogLoaded: timing === 'saved catalog' };
            const work = config('work', 'work');
            const host = harness({ [home.credentialKey]: oauth('home'), [work.credentialKey]: oauth('work') });
            const first = deferred<CodexModel[]>();
            const models = [model('gpt-home')];
            mocks.catalog.mockReturnValueOnce(first.promise).mockResolvedValue(models);
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [home, work] });
            const pending = remote().refreshCatalog({ accountLabel: 'home', ...(home.catalogLoaded ? {} : { afterLogin: true as const }) });
            await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
            host.remountAfterConfigEdit(async next => {
                if (timing === 'before remount' && host.updates.length === 1) {
                    first.resolve(models);
                    await tick();
                }
                host.dispose();
                void new OpenAICodexAuthService(host.ctx, next);
            });
            await remote().updateAccount({ accountLabel: 'work', newLabel: 'work', autoRefreshLimits: true });
            await tick();
            const joined = remote().refreshCatalog({ accountLabel: 'home', afterLogin: true });
            if (timing !== 'before remount') first.resolve(models);
            for (const result of await Promise.all([pending, joined])) {
                expect(result.accounts[0]).toMatchObject({
                    catalogStatus: 'ready',
                    catalogError: '',
                    models: expect.arrayContaining([choice('gpt-home')])
                });
                expect(result.accounts[1]?.autoRefreshLimits).toBe(true);
            }
            expect(mocks.catalog).toHaveBeenCalledOnce();
            expect(host.updates).toHaveLength(2);
            expect(host.updates[1]?.accounts[1]?.autoRefreshLimits).toBe(true);
        }
    );

    it('returns the catalog write failure to both callers after a remount and rollback', async () => {
        const work = config('work', 'work');
        const host = harness({ [work.credentialKey]: oauth('work') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        const previous = await remote().snapshot();
        host.remountAfterConfigEdit(next => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
            throw new Error('Synthetic configuration write failure');
        });
        mocks.catalog.mockResolvedValue([model('gpt-new')]);
        const refresh = () => remote().refreshCatalog({ accountLabel: 'work' });
        const results = await Promise.all([refresh(), refresh()]);
        expect(mocks.catalog).toHaveBeenCalledOnce();
        for (const result of [...results, await remote().snapshot()])
            expect(result.accounts[0]).toMatchObject({
                catalogStatus: 'error',
                catalogError: expect.stringContaining('storage failed'),
                models: previous.accounts[0]?.models
            });
        expect(mocks.hostLog).toHaveBeenCalledWith(
            expect.objectContaining({ event: 'catalog_refresh', phase: 'failed', errorCode: 'storage_failed' })
        );
        host.remountAfterConfigEdit(next => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
        });
        expect((await refresh()).accounts[0]).toMatchObject({
            catalogStatus: 'ready',
            catalogError: '',
            models: expect.arrayContaining([choice('gpt-new')])
        });
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
    });

    it.each(['work', 'replacement'])('requests the first catalog after remounted sign-in with a saved list (%s)', async accountId => {
        const work = config('work', 'work', 'device-code', [choice('gpt-alpha', 'Preferred'), choice('gpt-saved')]);
        const host = harness({ [work.credentialKey]: oauth('work') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        host.remountAfterConfigEdit(next => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
        });
        const catalog = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(catalog.promise);
        mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth(accountId)));
        const result = await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        expect(result.status).toBe('done');
        expect(result.accounts[0]?.catalogStatus).toBe('fallback');
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
        const joined = remote().refreshCatalog({ accountLabel: 'work', afterLogin: true });
        catalog.reject(new Error('Synthetic failure'));
        expect((await joined).accounts[0]).toMatchObject({ catalogStatus: 'error', models: expect.arrayContaining(work.models) });
        expect((await remote().snapshot()).accounts[0]?.catalogStatus).toBe('error');
        expect(mocks.catalog).toHaveBeenCalledOnce();
        expect(host.updates).toHaveLength(1);
    });

    it.each(['before', 'after'] as const)('retains the first Work catalog error when Home finishes %s the login poll', async order => {
        const home = { ...config('home', 'home'), catalogLoaded: false };
        const work = config('work', 'work', 'device-code', [choice('gpt-saved', 'Preferred')]);
        const host = harness({ [home.credentialKey]: oauth('home'), [work.credentialKey]: oauth('work') });
        const first = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('Synthetic catalog failure'));
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [home, work] });
        const pending = remote().refreshCatalog({ accountLabel: 'home', afterLogin: true });
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
        host.remountAfterConfigEdit(next => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
        });
        mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth('work')));
        await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        await vi.waitFor(() =>
            expect(mocks.hostLog).toHaveBeenCalledWith(
                expect.objectContaining({ event: 'catalog_refresh', phase: 'failed', accountLabel: 'work' })
            )
        );
        const failed = {
            catalogStatus: 'error',
            catalogError: expect.stringContaining('retained previous models'),
            models: expect.arrayContaining(work.models)
        };
        if (order === 'after') expect((await remote().snapshot()).accounts[1]).toMatchObject(failed);
        first.resolve([model('gpt-home')]);
        await pending;
        const result = await remote().snapshot();
        expect(result.status).toBe('done');
        expect(result.accounts[0]?.catalogStatus).toBe('ready');
        expect(result.accounts[1]).toMatchObject(failed);
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
        expect(host.updates).toHaveLength(2);
        const retry = await remote().refreshCatalog({ accountLabel: 'work' });
        expect(retry.accounts[1]).toMatchObject({ catalogStatus: 'ready', catalogError: '' });
        expect(mocks.catalog).toHaveBeenCalledTimes(3);
    });

    it('starts a new catalog on confirmed reauthentication after a failed first load without saved models', async () => {
        const work = { ...config('work', 'work'), catalogLoaded: false };
        const host = harness({ [work.credentialKey]: oauth('work') });
        mocks.catalog.mockRejectedValueOnce(new Error('Synthetic failure')).mockResolvedValueOnce([model('gpt-new')]);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        expect((await remote().refreshCatalog({ accountLabel: 'work', afterLogin: true })).accounts[0]?.catalogStatus).toBe('error');
        host.remountAfterConfigEdit(next => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
        });
        mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth('work')));
        await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        await vi.waitFor(async () =>
            expect((await remote().snapshot()).accounts[0]).toMatchObject({
                catalogStatus: 'ready',
                catalogError: '',
                models: expect.arrayContaining([choice('gpt-new')])
            })
        );
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
        expect(host.updates).toHaveLength(2);
    });

    it('distinguishes a catalog storage failure and keeps the previous models', async () => {
        const account = config('work', 'work');
        const host = harness({ [account.credentialKey]: oauth('work') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        host.rejectNextConfigEdit();
        mocks.catalog.mockResolvedValueOnce([model('gpt-6.3-astra')]);
        const previous = await remote().snapshot();
        const result = await remote().refreshCatalog({ accountLabel: 'work' });
        expect(result.accounts[0]).toMatchObject({
            catalogStatus: 'error',
            catalogError: expect.stringContaining('storage failed'),
            models: previous.accounts[0]?.models
        });
        expect(mocks.hostLog).toHaveBeenCalledWith(
            expect.objectContaining({ event: 'catalog_refresh', phase: 'failed', errorCode: 'storage_failed' })
        );
    });

    it('retains fallback models until first success; then retains the last successful set on errors and reconciles fresh catalog', async () => {
        const account = config('work', 'account-work', 'device-code', [
            choice('gpt-alpha', 'Friendly', false),
            choice('retired', 'Retired')
        ]);
        account.catalogLoaded = false;
        const host = harness({ [account.credentialKey]: oauth('account-work') });
        mocks.catalog
            .mockRejectedValueOnce(new Error('private catalog response secret'))
            .mockResolvedValueOnce([model('gpt-alpha'), model('gpt-beta')]);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        const initial = await remote().snapshot();
        expect(initial.accounts[0]?.catalogStatus).toBe('fallback');
        expect(initial.accounts[0]?.models).toEqual([choice('gpt-alpha', 'Friendly', false), choice('gpt-beta')]);
        const failed = await remote().refreshCatalog({ accountLabel: 'work' });
        expect(failed.accounts[0]).toMatchObject({
            catalogStatus: 'error',
            catalogError: expect.stringContaining('retained previous models from fallback')
        });
        expect(JSON.stringify(failed)).not.toContain('private catalog response secret');
        const joined = await remote().refreshCatalog({ accountLabel: 'work', afterLogin: true });
        expect(joined.accounts[0]?.catalogStatus).toBe('error');
        expect(mocks.catalog).toHaveBeenCalledTimes(1);
        const fresh = await remote().refreshCatalog({ accountLabel: 'work' });
        expect(fresh.accounts[0]).toMatchObject({ catalogStatus: 'ready', catalogError: '' });
        expect(fresh.accounts[0]?.models).toEqual([choice('gpt-alpha', 'Friendly', false), choice('gpt-beta')]);
    });

    it('never substitutes another account or a different upstream ID for a retired model with the same name', async () => {
        const id = 'vendor/shared';
        const work = config('work', 'first', 'device-code', [choice(id, 'Custom')]);
        const home = config('home', 'second', 'browser-oauth', [choice(id, 'Custom')]);
        const host = harness({ [work.credentialKey]: oauth('first'), [home.credentialKey]: oauth('second') });
        onTestFinished(host.dispose);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work, home] });
        const adapter = registeredAdapter(host);
        for (const [accountLabel, contextWindow] of [
            ['work', 64000],
            ['home', 32000]
        ] as const) {
            mocks.catalog.mockResolvedValueOnce([{ ...model(id), contextWindow }]);
            await remote().refreshCatalog({ accountLabel });
            const route = `${accountLabel}/${id}`;
            expect(await adapter.resolveModel(ProviderRoute, route)).toMatchObject({
                id: route,
                name: `${accountLabel}/Custom`,
                context: { contextWindow }
            });
        }
        mocks.catalog.mockResolvedValueOnce([model('replacement', 'Custom')]);
        await remote().refreshCatalog({ accountLabel: 'work' });
        const stale = adapter.stream({ provider: ProviderRoute, model: `work/${id}`, messages: [] });
        await expect(stale[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: 'MODEL_UNSUPPORTED' });
        expect(mocks.providerStream).not.toHaveBeenCalled();
        const survivor = `home/${id}`;
        expect(await adapter.listModels(ProviderRoute)).toContainEqual({ provider: ProviderRoute, id: survivor, name: 'home/Custom' });
        const stream = adapter.stream({ provider: ProviderRoute, model: survivor, messages: [] });
        for await (const chunk of stream) expect(chunk.type).toBeDefined();
        expect(mocks.providerStream).toHaveBeenCalledOnce();
        expect(mocks.providerStream.mock.calls[0]?.[0].id).toBe(id);
        expect(mocks.providerStream.mock.calls[0]?.[2]?.apiKey === 'access-second').toBe(true);
    });

    it('keeps the selected route through rename, refresh, restart and clearing a model name', async () => {
        const accountLabel = 'openai-home';
        const upstream = 'gpt-6.3-astra';
        const selected = `${accountLabel}/${upstream}`;
        const account = { ...config(accountLabel, 'original'), displayName: 'home' };
        const seed = { [account.credentialKey]: oauth('original') };
        const host = harness(seed);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        mocks.catalog.mockResolvedValue([model(upstream)]);
        await remote().refreshCatalog({ accountLabel });
        const disabled = [choice('gpt-beta', 'Beta', false), choice('gpt-alpha', 'Alpha', false)];
        await remote().saveModels({ accountLabel, models: [choice(upstream, ' Astra '), ...disabled] });
        const expected = { id: selected, name: 'home/Astra', provider: ProviderRoute };
        expect(await registeredAdapter(host).listModels(ProviderRoute)).toEqual([expected]);
        await remote().refreshCatalog({ accountLabel });
        const saved = host.updates.at(-1);
        expect(saved?.accounts[0]?.models).toEqual([choice(upstream, 'Astra'), ...disabled]);
        if (!saved) throw new Error('Missing saved catalog');
        host.dispose();
        const restarted = harness(seed);
        void new OpenAICodexAuthService(restarted.ctx, saved);
        const adapter = registeredAdapter(restarted);
        expect(await adapter.listModels(ProviderRoute)).toEqual([expected]);
        expect(await adapter.resolveModel(ProviderRoute, selected)).toMatchObject(expected);
        expect((await adapter.prepareCall(ProviderRoute, selected)).model).toMatchObject(expected);
        await expect(adapter.resolveModel(ProviderRoute, 'home/Astra')).rejects.toThrow();
        for await (const chunk of adapter.stream({ provider: ProviderRoute, model: selected, messages: [] }))
            expect(chunk.type).toBeDefined();
        expect(mocks.providerStream.mock.calls.at(-1)?.[0]).toMatchObject({ id: upstream, provider: ProviderRoute });
        expect(restarted.calls.resolved).toContain(account.credentialKey);
        for (const blank of ['', '   ']) {
            await remote().saveModels({ accountLabel, models: [choice(upstream, blank), ...disabled] });
            expect(await adapter.listModels(ProviderRoute)).toEqual([{ ...expected, name: `home/${upstream}` }]);
            expect(await adapter.resolveModel(ProviderRoute, selected)).toMatchObject({ id: selected, name: `home/${upstream}` });
            expect(restarted.updates.at(-1)?.accounts[0]?.models[0]).toEqual(choice(upstream));
        }
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
    });

    it('keeps legacy duplicate aliases editable and restores unambiguous labels without changing other accounts', async () => {
        const models = [choice('gpt-alpha', ' Shared '), choice('gpt-beta', 'Shared', false), choice('third', 'gpt-alpha')];
        const work = config('work', 'account-work', 'device-code', models);
        const home = config('home', 'account-home', 'device-code', [choice('gpt-alpha', 'Shared')]);
        const host = harness({ [work.credentialKey]: oauth('account-work'), [home.credentialKey]: oauth('account-home') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work, home] });
        const adapter = registeredAdapter(host);
        expect((await adapter.listModels(ProviderRoute)).map(item => item.name)).toEqual([
            'work/gpt-alpha',
            'work/third',
            'home/Shared',
            'home/gpt-beta'
        ]);
        expect(await adapter.resolveModel(ProviderRoute, 'work/third')).toMatchObject({ name: 'work/third' });
        const save = (rows: typeof models) => remote().saveModels({ accountLabel: 'work', models: rows });
        for (const rows of [models, [choice('gpt-beta', 'gpt-alpha', false), choice('gpt-alpha', '  '), choice('third')]]) {
            const rejected = await save(rows);
            expect(rejected.duplicateModelIds?.toSorted()).toEqual(['gpt-alpha', 'gpt-beta']);
            expect(rejected.accounts[0]?.models).toEqual(models);
            expect(host.updates).toHaveLength(0);
        }
        const fixed = [choice('gpt-beta', 'shared', false), choice('third'), choice('gpt-alpha', 'Shared')];
        expect((await save(fixed)).accounts[0]?.models).toEqual(fixed);
        expect(host.updates).toHaveLength(1);
        expect((await adapter.listModels(ProviderRoute)).map(item => item.name)).toEqual([
            'work/third',
            'work/Shared',
            'home/Shared',
            'home/gpt-beta'
        ]);
    });

    it('saves only complete catalogs and rejects stale or disabled model requests', async () => {
        const account = config('work', 'account-work', 'device-code', [choice('gpt-alpha'), choice('gpt-beta')]);
        const host = harness({ [account.credentialKey]: oauth('account-work') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        await expect(remote().saveModels({ accountLabel: 'work', models: [choice('gpt-alpha')] })).rejects.toThrow(
            'OpenAI Hub operation failed'
        );
        await remote().saveModels({ accountLabel: 'work', models: [choice('gpt-alpha', 'A', false), choice('gpt-beta')] });
        expect(await registeredAdapter(host).listModels(ProviderRoute)).toEqual([
            { provider: ProviderRoute, id: 'work/gpt-beta', name: 'work/gpt-beta' }
        ]);
        await expect(registeredAdapter(host).resolveModel(ProviderRoute, 'work/retired')).rejects.toMatchObject({
            code: 'MODEL_UNSUPPORTED'
        });
    });

    it('allows deleting the final account and drops all stale route models', async () => {
        const account = config('last', 'last-account');
        const host = harness({ [account.credentialKey]: oauth('last-account') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        expect(await registeredAdapter(host).listModels(ProviderRoute)).toHaveLength(2);
        const empty = await remote().deleteAccount({ accountLabel: 'last' });
        expect(empty.accounts).toEqual([]);
        expect(await registeredAdapter(host).listModels(ProviderRoute)).toEqual([]);
        await expect(registeredAdapter(host).resolveModel(ProviderRoute, 'last/gpt-alpha')).rejects.toThrow('Stale OpenAI Hub account');
    });

    it.each(['delete rollback', 'rename before failure', 'rename before success'])(
        'releases a stale catalog request for retry after %s without remounting',
        async operation => {
            const account = config('work', 'account-work');
            const host = harness({ [account.credentialKey]: oauth('account-work') });
            const catalog = deferred<CodexModel[]>();
            mocks.catalog.mockReturnValueOnce(catalog.promise).mockResolvedValue([model('gpt-fresh')]);
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
            const previous = await remote().snapshot();
            const loading = remote().refreshCatalog({ accountLabel: 'work' });
            await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
            const accountLabel = operation === 'delete rollback' ? 'work' : 'renamed';
            if (operation === 'delete rollback') {
                host.remountAfterConfigEdit(async next => {
                    if (next.accounts.length) return;
                    catalog.reject(new Error('Synthetic catalog failure'));
                    await loading;
                    throw new Error('Synthetic configuration write failure');
                });
                await expect(remote().deleteAccount({ accountLabel })).rejects.toThrow('OpenAI Hub operation failed');
            } else {
                await remote().updateAccount({ accountLabel: 'work', newLabel: accountLabel, autoRefreshLimits: false });
                if (operation === 'rename before success') catalog.resolve([model('gpt-stale')]);
                else catalog.reject(new Error('Synthetic catalog failure'));
                await loading;
            }
            expect((await remote().snapshot()).accounts[0]).toMatchObject({
                accountLabel,
                loggedIn: true,
                models: previous.accounts[0]?.models
            });
            const retry = () => remote().refreshCatalog({ accountLabel });
            const results = await Promise.all([retry(), retry()]);
            expect(mocks.catalog).toHaveBeenCalledTimes(2);
            for (const result of results) {
                expect(result.accounts[0]).toMatchObject({
                    accountLabel,
                    catalogStatus: 'ready',
                    catalogError: '',
                    models: expect.arrayContaining([choice('gpt-fresh')])
                });
            }
        }
    );

    it.each([true, false])('starts a separate catalog for the new ID before the old reply (saved: %s)', async catalogLoaded => {
        const account = { ...config('work', 'work'), catalogLoaded };
        const host = harness({ [account.credentialKey]: oauth('work') });
        const first = deferred<CodexModel[]>();
        const second = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(first.promise).mockReturnValue(second.promise);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        const previous = remote().refreshCatalog({ accountLabel: 'work' });
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
        await remote().updateAccount({ accountLabel: 'work', newLabel: 'office', autoRefreshLimits: false });
        const refresh = () => remote().refreshCatalog({ accountLabel: 'office' });
        // Первый каталог должен загружаться без ручного запроса и после переименования.
        const manual = catalogLoaded ? refresh() : undefined;
        await tick();
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
        first.resolve([model('gpt-stale')]);
        await previous;
        expect(host.updates).toHaveLength(1);
        const joined = refresh();
        second.resolve([model('gpt-fresh')]);
        for (const result of await Promise.all(manual ? [manual, joined] : [joined])) {
            expect(result.accounts[0]).toMatchObject({
                accountLabel: 'office',
                catalogStatus: 'ready',
                models: expect.arrayContaining([choice('gpt-fresh')])
            });
        }
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
        expect(host.updates).toHaveLength(2);
    });

    it.each([true, false])('resumes the first catalog after a remounted rename (rollback: %s)', async rollback => {
        const account = { ...config('work', 'work'), catalogLoaded: false };
        const host = harness({ [account.credentialKey]: oauth('work') });
        const first = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(first.promise).mockResolvedValue([model('gpt-fresh')]);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        const original = { accounts: [account] };
        void new OpenAICodexAuthService(host.ctx, original);
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
        host.remountAfterConfigEdit(next => {
            if (host.updates.length !== 1) return;
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
            if (!rollback) return;
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, original);
            throw new Error('Synthetic configuration write failure');
        });
        const rename = remote().updateAccount({ accountLabel: 'work', newLabel: 'office', autoRefreshLimits: false });
        if (rollback) await expect(rename).rejects.toThrow('OpenAI Hub operation failed');
        else await rename;
        first.resolve([model('gpt-stale')]);
        await vi.waitFor(async () =>
            expect((await remote().snapshot()).accounts[0]).toMatchObject({
                accountLabel: rollback ? 'work' : 'office',
                catalogStatus: 'ready',
                models: expect.arrayContaining([choice('gpt-fresh')])
            })
        );
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
        expect(host.updates).toHaveLength(2);
    });

    it.each([true, false])('ends first catalog loading after failed deletion (remount: %s)', async remount => {
        const account = { ...config('work', 'work'), catalogLoaded: false };
        const host = harness({ [account.credentialKey]: oauth('work') });
        const first = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(first.promise).mockResolvedValue([model('gpt-fresh')]);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        const mount = (next: PluginConfig) => {
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, next);
        };
        const original = { accounts: [account] };
        void new OpenAICodexAuthService(host.ctx, original);
        const request = { accountLabel: 'work' };
        const loading = remote().refreshCatalog(request);
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
        const previous = await remote().snapshot();
        expect(previous.accounts[0]?.catalogStatus).toBe('fallback');
        host.remountAfterConfigEdit(async next => {
            if (next.accounts.length) return;
            if (remount) mount(next);
            first.reject(new Error('Synthetic catalog failure'));
            await loading;
            if (remount) mount(original);
            throw new Error('Synthetic configuration write failure');
        });
        await expect(remote().deleteAccount(request)).rejects.toThrow('OpenAI Hub operation failed');
        expect((await remote().snapshot()).accounts[0]).toMatchObject({
            loggedIn: true,
            catalogStatus: 'error',
            catalogError: expect.stringMatching(/.+/),
            models: previous.accounts[0]?.models
        });
        expect(mocks.catalog).toHaveBeenCalledOnce();
        expect((await remote().refreshCatalog(request)).accounts[0]).toMatchObject({ catalogStatus: 'ready', catalogError: '' });
        expect(mocks.catalog).toHaveBeenCalledTimes(2);
    });

    it.each(['success', 'failure'])('does not overlay a late catalog %s on the new owner of the same ID', async outcome => {
        const home = config('home', 'home');
        const work = config('work', 'work');
        const host = harness({ [home.credentialKey]: oauth('home'), [work.credentialKey]: oauth('work') });
        const first = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(first.promise).mockResolvedValue([model('gpt-work')]);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [home, work] });
        const loading = remote().refreshCatalog({ accountLabel: 'home' });
        await vi.waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
        await remote().updateAccount({ accountLabel: 'home', newLabel: 'office', autoRefreshLimits: false });
        await remote().updateAccount({ accountLabel: 'work', newLabel: 'home', autoRefreshLimits: false });
        const fresh = await remote().refreshCatalog({ accountLabel: 'home' });
        expect(fresh.accounts[1]?.models).toContainEqual(choice('gpt-work'));
        if (outcome === 'success') first.resolve([model('gpt-stale')]);
        else first.reject(new Error('Synthetic catalog failure'));
        expect((await loading).accounts).toEqual(fresh.accounts);
        expect((await remote().snapshot()).accounts).toEqual(fresh.accounts);
        expect(host.updates).toHaveLength(3);
    });

    it('ignores an in-flight catalog result after its account is deleted', async () => {
        const account = config('work', 'account-work');
        const neighbor = config('neighbor', 'neighbor-account');
        const host = harness({ [account.credentialKey]: oauth('account-work'), [neighbor.credentialKey]: oauth('neighbor-account') });
        const pendingCatalog = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(pendingCatalog.promise);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account, neighbor] });
        const loading = remote().refreshCatalog({ accountLabel: 'work' });
        await tick();
        const removed = await remote().deleteAccount({ accountLabel: 'work' });
        pendingCatalog.resolve([model('gpt-beta')]);
        await loading;
        expect(removed.accounts.map(item => item.accountLabel)).toEqual(['neighbor']);
        expect((await remote().snapshot()).accounts.map(item => item.accountLabel)).toEqual(['neighbor']);
        expect(host.updates).toHaveLength(1);
        expect(host.values.has(neighbor.credentialKey)).toBe(true);
    });

    it('prevents an old runtime catalog response from mutating the remounted runtime', async () => {
        const account = config('work', 'account-work');
        const host = harness({ [account.credentialKey]: oauth('account-work') });
        const pendingCatalog = deferred<CodexModel[]>();
        mocks.catalog.mockReturnValueOnce(pendingCatalog.promise);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        const oldRefresh = remote().refreshCatalog({ accountLabel: 'work' });
        await tick();
        host.dispose();
        void new OpenAICodexAuthService(host.ctx, { accounts: [account] });
        pendingCatalog.resolve([model('gpt-beta')]);
        await oldRefresh;
        expect((await remote().snapshot()).accounts.map(item => item.accountLabel)).toEqual(['work']);
        expect(host.updates).toEqual([]);
    });

    it('cancels in-flight OAuth work when the Host runtime is disposed for remount', async () => {
        const host = harness();
        let loginSignal: AbortSignal | undefined;
        mocks.oauthLogin.mockImplementation(async interaction => {
            loginSignal = interaction.signal;
            interaction.notify({ type: 'device_code', userCode: 'TEST-CODE', verificationUri: 'https://auth.openai.com/codex/device' });
            return new Promise(() => undefined);
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        const waiting = await remote().startLogin({ accountLabel: 'pending', authMethod: 'device-code' });
        expect(waiting).toMatchObject({ status: 'waiting', deviceCode: 'TEST-CODE' });
        host.dispose();
        expect(loginSignal?.aborted).toBe(true);
        expect(host.values.size).toBe(0);
    });

    it('keeps browser OAuth waiting on its callback prompt and rejects that prompt on runtime cancellation', async () => {
        const host = harness();
        let promptCancelled = false;
        mocks.oauthLogin.mockImplementation(async interaction => {
            interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize' });
            try {
                await interaction.prompt({ type: 'manual_code', message: 'Complete browser sign-in' });
            } catch {
                promptCancelled = true;
                throw new Error('synthetic prompt cancelled');
            }
            return {
                type: 'oauth',
                access: 'unused-access',
                refresh: 'unused-refresh',
                expires: Date.now() + 3_600_000,
                accountId: 'unused-account'
            };
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        const waiting = await remote().startLogin({ accountLabel: 'browser', authMethod: 'browser-oauth' });
        expect(waiting).toMatchObject({ status: 'waiting', verificationUri: 'https://auth.openai.com/oauth/authorize' });
        host.dispose();
        await tick();
        expect(promptCancelled).toBe(true);
        expect(host.values.size).toBe(0);
    });

    it('waits until the browser callback prompt is ready before returning the sign-in snapshot', async () => {
        const host = harness();
        const authorizationPage = Promise.withResolvers<void>();
        let promptReady = false;
        mocks.oauthLogin.mockImplementation(async interaction => {
            interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize' });
            await authorizationPage.promise;
            promptReady = true;
            await interaction.prompt({ type: 'manual_code', message: 'Complete browser sign-in' });
            return {
                type: 'oauth',
                access: 'unused-access',
                refresh: 'unused-refresh',
                expires: Date.now() + 3_600_000,
                accountId: 'unused-account'
            };
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        let settled = false;
        const started = remote()
            .startLogin({ accountLabel: 'browser', authMethod: 'browser-oauth' })
            .then(value => {
                settled = true;
                return value;
            });
        await tick();
        expect(settled).toBe(false);
        authorizationPage.resolve();
        const waiting = await started;
        expect(promptReady).toBe(true);
        expect(waiting).toMatchObject({ status: 'waiting', callbackUrlRequested: true });
        host.dispose();
        await tick();
    });

    it.each([false, true])('marks an accepted callback as processing and supports cancellation=%s', async cancel => {
        const host = harness();
        const exchange = deferred<void>();
        mocks.oauthLogin.mockImplementation(async interaction => {
            interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize' });
            await interaction.prompt({ type: 'manual_code', message: 'Complete browser sign-in' });
            await exchange.promise;
            return {
                type: 'oauth',
                access: 'synthetic-access',
                refresh: 'synthetic-refresh',
                expires: Date.now() + 3_600_000,
                accountId: 'synthetic-account'
            };
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        await remote().startLogin({ accountLabel: 'browser', authMethod: 'browser-oauth' });
        expect(await remote().submitCallbackUrl({ url: 'http://localhost:1455/auth/callback?code=test&state=test' })).toMatchObject({
            status: 'starting',
            callbackUrlRequested: false,
            verificationUri: '',
            deviceCode: ''
        });
        await expect(remote().submitCallbackUrl({ url: 'http://localhost:1455/auth/callback?code=test&state=test' })).rejects.toThrow();
        if (cancel) await remote().cancelLogin();
        exchange.resolve();
        await vi.waitFor(async () => expect((await remote().snapshot()).status).toBe(cancel ? 'idle' : 'done'));
        if (cancel) expect((await remote().snapshot()).accounts).toEqual([]);
    });

    it('uses the current Hub transport after a proxy reload during browser login', async () => {
        const host = harness();
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        const previous = vi.fn(async () => new Response());
        const routes: (string | undefined)[] = [];
        vi.stubGlobal('fetch', previous);
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        mocks.oauthLogin.mockImplementationOnce(async (interaction: AuthInteraction, request: typeof fetch) => {
            interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize' });
            await interaction.prompt({ type: 'manual_code', message: 'Complete browser sign-in' });
            await request('https://example.invalid/');
            throw new BrowserLoginError('Synthetic exchange failure');
        });
        await remote().startLogin({ accountLabel: 'work', authMethod: 'browser-oauth' });
        vi.stubGlobal('fetch', async () => {
            routes.push(currentNetworkProvider());
            return new Response();
        });
        await remote().submitCallbackUrl({ url: 'http://localhost:1455/auth/callback?code=test&state=test' });
        await vi.waitFor(async () => expect((await remote().snapshot()).status).toBe('error'));
        expect(previous).not.toHaveBeenCalled();
        expect(routes).toEqual([ProviderRoute]);
    });

    it('keeps the browser login alive after a token timeout and retries without another callback prompt', async () => {
        const host = harness();
        const retryWaiting = deferred<void>();
        let callbackReceived = '';
        mocks.oauthLogin.mockImplementation(
            async (
                interaction: AuthInteraction,
                _request: typeof fetch,
                _report: (event: OpenAIHubLogEvent) => void,
                waitForRetry: ((error: BrowserLoginError, signal?: AbortSignal) => Promise<void>) | undefined
            ) => {
                interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize' });
                callbackReceived = await interaction.prompt({ type: 'manual_code', message: 'Complete browser sign-in' });
                if (!waitForRetry) throw new Error('Retry handler unavailable');
                const retry = waitForRetry(new BrowserLoginError('Connection timed out.'), interaction.signal);
                retryWaiting.resolve();
                await retry;
                return {
                    type: 'oauth',
                    access: 'synthetic-access',
                    refresh: 'synthetic-refresh',
                    expires: Date.now() + 3_600_000,
                    accountId: 'synthetic-account'
                };
            }
        );
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        const waiting = await remote().startLogin({ accountLabel: 'browser-retry', authMethod: 'browser-oauth' });
        expect(waiting).toMatchObject({ status: 'waiting', callbackUrlRequested: true });
        const callbackUrl = 'http://localhost:1455/auth/callback?code=test&state=test';
        await remote().submitCallbackUrl({ url: callbackUrl });
        await retryWaiting.promise;
        expect(await remote().snapshot()).toMatchObject({ status: 'error', retryAvailable: true, error: 'Connection timed out.' });
        expect(callbackReceived).toBe(callbackUrl);
        expect(await remote().retryLogin()).toMatchObject({ status: 'starting', retryAvailable: false });
        await vi.waitFor(async () => expect((await remote().snapshot()).status).toBe('done'));
        expect(mocks.oauthLogin).toHaveBeenCalledOnce();
        expect(JSON.stringify(await remote().snapshot())).not.toContain('test');
    });

    it.each([
        ['http://', ''],
        ['http://', '&scope=openid+profile+email+offline_access'],
        ['', '&scope=openid+profile+email+offline_access&iss=https%3A%2F%2Fauth.openai.com']
    ])(
        'passes a validated localhost callback with prefix %j and metadata %s through the browser OAuth prompt',
        async (prefix, metadata) => {
            const host = harness();
            let sdkReceived = '';
            mocks.oauthLogin.mockImplementation(async interaction => {
                interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/oauth/authorize' });
                sdkReceived = await interaction.prompt({ type: 'manual_code', message: 'Complete browser sign-in' });
                return {
                    type: 'oauth',
                    access: 'synthetic-access',
                    refresh: 'synthetic-refresh',
                    expires: Date.now() + 3_600_000,
                    accountId: 'synthetic-account'
                };
            });
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx);
            const waiting = await remote().startLogin({ accountLabel: 'browser', authMethod: 'browser-oauth' });
            expect(waiting).toMatchObject({ status: 'waiting', callbackUrlRequested: true });
            for (const [url, callbackError] of [
                ['not-a-url', 'invalid_url'],
                ['https://localhost:1455/auth/callback?code=sample&state=sample', 'invalid_endpoint'],
                ['http://example.com:1455/auth/callback?code=sample&state=sample', 'invalid_endpoint'],
                ['http://localhost:1455/other?code=sample&state=sample', 'invalid_endpoint'],
                ['http://user:sample@localhost:1455/auth/callback?code=sample&state=sample', 'invalid_endpoint'],
                ['http://localhost:1455/auth/callback?code=sample&state=sample#fragment', 'invalid_endpoint'],
                ['http://localhost:1455/auth/callback?state=sample&scope=openid', 'missing_code'],
                ['http://localhost:1455/auth/callback?code=sample&scope=openid', 'missing_state'],
                ['http://localhost:1455/auth/callback?code=sample&code=other&state=sample&scope=openid', 'duplicate_code'],
                ['http://localhost:1455/auth/callback?code=sample&state=sample&state=other&scope=openid', 'duplicate_state']
            ] as const) {
                await expect(remote().submitCallbackUrl({ url })).rejects.toThrow();
                expect(mocks.hostLog).toHaveBeenCalledWith({
                    event: 'login',
                    phase: 'failed',
                    operation: 'submitCallbackUrl',
                    errorCode: 'validation_failed',
                    callbackError
                });
                expect((await remote().snapshot()).callbackUrlRequested).toBe(true);
                expect(sdkReceived).toBe('');
            }
            expect(JSON.stringify(mocks.hostLog.mock.calls)).not.toContain('sample');
            vi.useFakeTimers();
            try {
                await vi.advanceTimersByTimeAsync(20 * 60 * 1000);
                expect(await remote().snapshot()).toMatchObject({ status: 'waiting', callbackUrlRequested: true });
            } finally {
                vi.useRealTimers();
            }
            const callback = `localhost:1455/auth/callback?code=sample&state=state-sample${metadata}`;
            await remote().submitCallbackUrl({ url: `${prefix}${callback}` });
            await vi.waitFor(async () => expect((await remote().snapshot()).status).toBe('done'));
            expect(sdkReceived).toBe(`http://${callback}`);
            expect(JSON.stringify(await remote().snapshot())).not.toContain('sample');
        }
    );

    it.each(['browser-oauth', 'device-code'] as const)('preserves the primary network failure for %s', async authMethod => {
        const host = harness();
        const cause = Object.assign(new Error('private-proxy-address timeout: 10000ms'), {
            name: 'ConnectTimeoutError',
            code: 'UND_ERR_CONNECT_TIMEOUT'
        });
        mocks.oauthLogin.mockRejectedValueOnce(new TypeError('private-callback-code', { cause }));
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        expect(await remote().startLogin({ accountLabel: 'network-failure', authMethod })).toMatchObject({ status: 'error' });
        expect(mocks.hostLog).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'login',
                phase: 'failed',
                state: 'error',
                authMethod,
                errorCode: 'oauth_connect_timeout',
                networkError: 'UND_ERR_CONNECT_TIMEOUT',
                networkTimeoutMs: 10000,
                loginAttemptId: expect.any(String)
            })
        );
        expect(JSON.stringify(mocks.hostLog.mock.calls)).not.toContain('private');
    });

    it('surfaces safe browser errors and keeps routine snapshots out of diagnostic history', async () => {
        const host = harness();
        const message = 'OpenAI Hub connection to auth.openai.com timed out. Check network and proxy settings.';
        mocks.oauthLogin.mockRejectedValueOnce(new BrowserLoginError(message));
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        expect(await remote().startLogin({ accountLabel: 'browser', authMethod: 'browser-oauth' })).toMatchObject({
            status: 'error',
            error: message
        });
        await remote().snapshot();
        await remote().snapshot();
        expect(mocks.hostLog).toHaveBeenCalledWith({ event: 'plugin', phase: 'started', diagnosticVersion: 3 });
        expect(mocks.hostLog.mock.calls.some(([event]) => event.operation === 'snapshot')).toBe(false);
    });

    it('refreshes only the selected account credential and never serializes rotated tokens', async () => {
        const expired = JSON.stringify({
            type: 'oauth',
            access: 'old-access-secret',
            refresh: 'old-refresh-secret',
            expires: 1,
            accountId: 'work-id'
        });
        const work = config('work', 'work-id');
        const neighbor = config('neighbor', 'neighbor-id');
        const host = harness({ [work.credentialKey]: expired, [neighbor.credentialKey]: oauth('neighbor-id') });
        mocks.oauthRefresh.mockResolvedValueOnce({
            type: 'oauth',
            access: 'new-access-secret',
            refresh: 'new-refresh-secret',
            expires: Date.now() + 3_600_000,
            accountId: 'work-id'
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work, neighbor] });
        const result = await remote().refreshUsage({ accountLabel: 'work' });
        expect(mocks.oauthRefresh).toHaveBeenCalledTimes(1);
        expect(host.values.get(work.credentialKey)).toContain('new-refresh-secret');
        expect(host.values.get(neighbor.credentialKey)).toContain('refresh-neighbor-id');
        expect(JSON.stringify(result)).not.toContain('new-access-secret');
        expect(JSON.stringify(result)).not.toContain('new-refresh-secret');
    });

    it.each([
        { balance: '12.50', unlimited: false },
        { balance: '', unlimited: true }
    ])('updates credits without limit windows (unlimited: $unlimited)', async ({ balance, unlimited }) => {
        const work = config('work', 'work-id');
        const host = harness({ [work.credentialKey]: oauth('work-id') });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        try {
            mocks.usage.mockResolvedValueOnce({ limited: false, limits: [], credits: { hasCredits: true, unlimited, balance } });
            const available = await remote().refreshUsage({ accountLabel: 'work' });
            expect(available.accounts[0]).toMatchObject({
                usageStatus: 'ready',
                usageLimits: [],
                usageCredits: balance,
                usageCreditsUnlimited: unlimited
            });

            const missing = await remote().refreshUsage({ accountLabel: 'work' });
            expect(missing.accounts[0]).toMatchObject({ usageLimits: [], usageCredits: '', usageCreditsUnlimited: false });
        } finally {
            host.dispose();
        }
    });

    it('restores independent reset counts without inventing usage or fetching cards on snapshots', async () => {
        const work = config('work', 'quota-work');
        const other = config('other', 'quota-other');
        const host = harness({ [work.credentialKey]: oauth('quota-work'), [other.credentialKey]: oauth('quota-other') }, testHome);
        try {
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            const mount = () => new OpenAICodexAuthService(host.ctx, { accounts: [work, other] });
            mount();
            mocks.resetCards.mockRejectedValueOnce(new Error('No card details'));
            const missing = await remote().refreshUsage({ accountLabel: 'work' });
            expect(missing.accounts[0]?.usageResetCredits).toBeUndefined();
            expect(missing.accounts[0]?.resetCardsStatus).toBe('error');

            mocks.usage.mockRejectedValueOnce(new Error('Usage unavailable'));
            mocks.resetCards.mockResolvedValueOnce({ availableCount: 3, cards: [{ id: 'temporary-card' }] });
            const countOnly = await remote().refreshUsage({ accountLabel: 'other' });
            expect(countOnly.accounts[1]).toMatchObject({ usageStatus: 'error', usageUpdatedAt: 0, usageResetCredits: 3 });
            mocks.usage.mockResolvedValueOnce({ limits: [], resetCredits: 0 });
            mocks.resetCards.mockRejectedValueOnce(new Error('No card details'));
            const fallback = await remote().refreshUsage({ accountLabel: 'work' });
            expect(fallback.accounts[0]).toMatchObject({
                usageUpdatedAt: missing.accounts[0]?.usageUpdatedAt,
                usageResetCredits: 0,
                resetCardsStatus: 'error',
                resetCards: []
            });
            host.dispose();
            mount();
            const restored = await remote().snapshot();
            expect(restored.accounts).toMatchObject([
                { accountLabel: 'work', usageResetCredits: 0, usageUpdatedAt: missing.accounts[0]?.usageUpdatedAt },
                {
                    accountLabel: 'other',
                    usageResetCredits: 3,
                    usageStatus: 'idle',
                    usageUpdatedAt: 0,
                    resetCards: [],
                    resetCardsStatus: 'idle'
                }
            ]);
            expect((await remote().snapshot()).accounts).toEqual(restored.accounts);
            expect(mocks.usage).toHaveBeenCalledTimes(3);
            expect(mocks.resetCards).toHaveBeenCalledTimes(3);

            mocks.resetCards.mockRejectedValueOnce(new Error('No card details'));
            const usageOnly = await remote().refreshUsage({ accountLabel: 'other' });
            expect(usageOnly.accounts[1]).toMatchObject({ usageStatus: 'ready', usageResetCredits: 3, resetCardsStatus: 'error' });
            await remote().deleteAccount({ accountLabel: 'work' });
            host.dispose();
            mount();
            const afterDelete = await remote().snapshot();
            expect(afterDelete.accounts[0]?.usageResetCredits).toBeUndefined();
            expect(afterDelete.accounts[1]?.usageResetCredits).toBe(3);
        } finally {
            host.dispose();
        }
    });

    describe('cancellable usage refresh', () => {
        const request = { accountLabel: 'work' };
        const work = config('work', 'work-id');
        async function mount() {
            const host = harness({ [work.credentialKey]: oauth('work-id') }, testHome);
            onTestFinished(host.dispose);
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
            return host;
        }

        it('returns current accounts without starting a stale poll after disabling or removing an account', async () => {
            await mount();
            const signal = new AbortController().signal;
            const poll = { ...request, automatic: true } as const;
            const disabled = await remote().refreshUsage(poll, signal);
            expect(disabled.accounts[0]).toMatchObject({ loggedIn: true, autoRefreshLimits: false });
            expect(mocks.usage).not.toHaveBeenCalled();
            expect(mocks.resetCards).not.toHaveBeenCalled();
            await remote().updateAccount({ ...request, newLabel: 'work', autoRefreshLimits: true });
            await remote().refreshUsage(poll, signal);
            expect(mocks.usage).toHaveBeenCalledOnce();
            await remote().deleteAccount(request);
            expect((await remote().refreshUsage(poll, signal)).accounts).toEqual([]);
            expect(mocks.usage).toHaveBeenCalledOnce();
            expect(mocks.resetCards).toHaveBeenCalledOnce();
            await expect(remote().refreshUsage(request, signal)).rejects.toThrow('OpenAI Hub operation failed');
        });

        it.each([
            { manual: true, remount: true },
            { manual: false, remount: true },
            { manual: true, remount: false },
            { manual: false, remount: false }
        ])('detaches automatic callers after disabling refresh ($manual, remount: $remount)', async ({ manual, remount }) => {
            const host = await mount();
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            if (remount) {
                host.remountAfterConfigEdit(next => {
                    host.dispose();
                    void new OpenAICodexAuthService(host.ctx, next);
                });
            }
            const update = { ...request, newLabel: 'work' };
            await remote().updateAccount({ ...update, autoRefreshLimits: true });
            const pending = await pendingUsageRequests();
            const automatic = remote().refreshUsage({ ...request, automatic: true });
            const shared = manual ? remote().refreshUsage(request, new AbortController().signal) : undefined;
            await tick();
            await remote().updateAccount({ ...update, autoRefreshLimits: false });
            expect(pending.signals.map(signal => signal.aborted)).toEqual([!manual, !manual]);
            expect((await automatic).accounts[0]).toMatchObject({ autoRefreshLimits: false, loggedIn: true });
            pending.complete();
            if (shared) {
                expect((await shared).accounts[0]).toMatchObject({ usageCredits: '42', autoRefreshLimits: false });
                expect((await remote().snapshot()).accounts[0]).toMatchObject({ usageCredits: '42', usageStatus: 'ready' });
            }
        });

        it('shares a pending poll with the new host after another account is edited', async () => {
            const other = config('other', 'other-id');
            const host = harness({ [work.credentialKey]: oauth('work-id'), [other.credentialKey]: oauth('other-id') }, testHome);
            onTestFinished(host.dispose);
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [{ ...work, autoRefreshLimits: true }, other] });
            const mounted = deferred<void>();
            const commit = deferred<void>();
            host.remountAfterConfigEdit(async next => {
                host.dispose();
                void new OpenAICodexAuthService(host.ctx, next);
                mounted.resolve();
                await commit.promise;
            });
            const pending = await pendingUsageRequests();
            const poll = remote().refreshUsage({ ...request, automatic: true });
            await tick();
            const read = deferred<void>();
            const resolve = host.ctx.credentials.resolve.bind(host.ctx.credentials);
            vi.spyOn(host.ctx.credentials, 'resolve').mockImplementationOnce(async ref => {
                await read.promise;
                return resolve(ref);
            });
            const startedBeforeEdit = remote().snapshot();
            const update = remote().updateAccount({ accountLabel: 'other', newLabel: 'renamed', autoRefreshLimits: false });
            await mounted.promise;
            const joined = remote().refreshUsage(request);
            await tick();
            expect(pending.signals.map(signal => signal.aborted)).toEqual([false, false]);
            pending.complete();
            const replies = await Promise.all([poll, joined]);
            commit.resolve();
            read.resolve();
            for (const result of [...replies, await update, await startedBeforeEdit, await remote().snapshot()]) {
                expect(result.accounts).toMatchObject([{ usageCredits: '42' }, { accountLabel: 'renamed', usageCredits: '' }]);
            }
            expect(mocks.usage).toHaveBeenCalledOnce();
            expect(mocks.resetCards).toHaveBeenCalledOnce();
        });

        it('keeps a manual result that arrives between disposal and the replacement host', async () => {
            const host = await mount();
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            const pending = await pendingUsageRequests();
            host.remountAfterConfigEdit(async next => {
                host.dispose();
                pending.complete();
                await tick();
                void new OpenAICodexAuthService(host.ctx, next);
            });
            const refresh = remote().refreshUsage(request);
            await tick();
            await remote().updateAccount({ ...request, newLabel: 'work', autoRefreshLimits: true });
            expect((await refresh).accounts[0]).toMatchObject({ usageCredits: '42', autoRefreshLimits: true });
            expect((await remote().snapshot()).accounts[0]).toMatchObject({ usageCredits: '42', usageStatus: 'ready' });
        });

        it('preserves a token rotated during a configuration remount and completes the manual refresh', async () => {
            const host = await mount();
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            const expired: OAuthCredential = { type: 'oauth', access: 'old', refresh: 'old', expires: 0, accountId: 'work-id' };
            const fresh = { ...expired, access: 'new', refresh: 'new', expires: Date.now() + 3600000 };
            host.values.set(work.credentialKey, JSON.stringify(expired));
            const rotation = deferred<OAuthCredential>();
            mocks.oauthRefresh.mockReturnValueOnce(rotation.promise);
            host.remountAfterConfigEdit(async next => {
                host.dispose();
                rotation.resolve(fresh);
                await tick();
                void new OpenAICodexAuthService(host.ctx, next);
            });
            const refresh = remote().refreshUsage(request);
            await tick();
            expect(mocks.oauthRefresh).toHaveBeenCalledOnce();
            await remote().updateAccount({ ...request, newLabel: 'work', autoRefreshLimits: true });
            expect(host.values.get(work.credentialKey)).toBe(JSON.stringify(fresh));
            expect((await refresh).accounts[0]).toMatchObject({ usageStatus: 'ready', expiresAt: fresh.expires });
            expect(mocks.usage).toHaveBeenCalledOnce();
        });

        it('does not transfer requests across a new sign-in with the same credential key', async () => {
            const host = await mount();
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            host.remountAfterConfigEdit(next => {
                host.dispose();
                void new OpenAICodexAuthService(host.ctx, next);
            });
            const pending = await pendingUsageRequests('ignore');
            const refresh = remote().refreshUsage(request);
            await tick();
            mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth('work-id', 'replacement')));
            await remote().startLogin({ ...request, authMethod: 'device-code', reauthenticate: true });
            pending.complete();
            await refresh;
            expect(pending.signals.map(signal => signal.aborted)).toEqual([true, true]);
            expect((await remote().snapshot()).accounts[0]?.usageCredits).toBe('');
        });

        it('keeps a pending request through a failed edit that remounts the original configuration', async () => {
            const host = await mount();
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            host.remountAfterConfigEdit(next => {
                host.dispose();
                void new OpenAICodexAuthService(host.ctx, next);
                host.dispose();
                void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
                throw new Error('Synthetic configuration write failure');
            });
            const pending = await pendingUsageRequests();
            const refresh = remote().refreshUsage(request);
            await tick();
            await expect(remote().updateAccount({ ...request, newLabel: 'work', autoRefreshLimits: true })).rejects.toThrow(
                'OpenAI Hub operation failed'
            );
            pending.complete();
            expect((await refresh).accounts[0]).toMatchObject({ usageCredits: '42', autoRefreshLimits: false });
            expect((await remote().snapshot()).accounts[0]?.usageCredits).toBe('42');
        });

        it.each([true, false])('does not report a pending deletion as final (remount: %s)', async remount => {
            const host = await mount();
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            await remote().updateAccount({ ...request, newLabel: 'work', autoRefreshLimits: true });
            const gate = deferred<void>();
            const editing = deferred<void>();
            host.remountAfterConfigEdit(async next => {
                if (remount) {
                    host.dispose();
                    void new OpenAICodexAuthService(host.ctx, next);
                }
                editing.resolve();
                await gate.promise;
                if (remount) {
                    host.dispose();
                    void new OpenAICodexAuthService(host.ctx, { accounts: [{ ...work, autoRefreshLimits: true }] });
                }
                throw new Error('Synthetic configuration write failure');
            });
            const pending = await pendingUsageRequests();
            const poll = { ...request, automatic: true } as const;
            const before = remote().refreshUsage(poll);
            await tick();
            const deletion = expect(remote().deleteAccount(request)).rejects.toThrow('OpenAI Hub operation failed');
            await editing.promise;
            const during = remote().refreshUsage(poll);
            await tick();
            gate.resolve();
            await deletion;
            expect(pending.signals.map(signal => signal.aborted)).toEqual([true, true]);
            for (const result of await Promise.all([before, during])) {
                expect(result.accounts[0]).toMatchObject({ accountLabel: 'work', loggedIn: true });
            }
        });

        it('aborts both GETs only when the last caller leaves and preserves previous data', async () => {
            await mount();
            const previous = await remote().refreshUsage(request);
            const pending = await pendingUsageRequests();
            const chat = new AbortController();
            const modal = new AbortController();
            const first = remote().refreshUsage(request, chat.signal);
            const second = remote().refreshUsage(request, modal.signal);
            await tick();
            chat.abort();
            expect((await first).accounts[0]?.usageStatus).toBe('loading');
            expect(pending.signals.map(signal => signal.aborted)).toEqual([false, false]);
            modal.abort();
            expect(pending.signals.map(signal => signal.aborted)).toEqual([true, true]);
            await expect(second).resolves.toEqual(previous);
            await tick();
            await expect(remote().snapshot()).resolves.toEqual(previous);
            expect(mocks.hostLog).not.toHaveBeenCalledWith(expect.objectContaining({ phase: 'failed' }));
        });

        it('ignores late responses after an immediate retry, including on disk', async () => {
            const host = await mount();
            const pending = await pendingUsageRequests('ignore');
            const poll = new AbortController();
            const cancelled = remote().refreshUsage(request, poll.signal);
            await tick();
            poll.abort();
            const fresh = remote().refreshUsage(request);
            await cancelled;
            expect((await fresh).accounts[0]).toMatchObject({ usageStatus: 'ready', usageCredits: '', usageResetCredits: 0 });
            pending.complete();
            await tick();
            expect((await remote().snapshot()).accounts[0]).toMatchObject({ usageCredits: '', usageResetCredits: 0 });
            expect(mocks.hostLog).not.toHaveBeenCalledWith(expect.objectContaining({ responseJson: expect.anything() }));
            host.dispose();
            await mount();
            expect((await remote().snapshot()).accounts[0]).toMatchObject({ usageCredits: '', usageResetCredits: 0 });
        });

        it.each([true, false])('keeps a shared manual refresh alive (Gateway signal: %s)', async withSignal => {
            await mount();
            const pending = await pendingUsageRequests();
            const poll = new AbortController();
            const automatic = remote().refreshUsage(request, poll.signal);
            await tick();
            const manual = remote().refreshUsage(request, withSignal ? new AbortController().signal : undefined);
            poll.abort();
            await automatic;
            expect(pending.signals.map(signal => signal.aborted)).toEqual([false, false]);
            pending.complete();
            expect((await manual).accounts[0]).toMatchObject({ usageStatus: 'ready', usageCredits: '42', usageResetCredits: 3 });
            expect(mocks.usage).toHaveBeenCalledOnce();
            expect(mocks.resetCards).toHaveBeenCalledOnce();
        });

        it('saves an already rotated credential without starting the cancelled GETs', async () => {
            const host = await mount();
            const expired: OAuthCredential = { type: 'oauth', access: 'old', refresh: 'old', expires: 0, accountId: 'work-id' };
            host.values.set(work.credentialKey, JSON.stringify(expired));
            const rotation = deferred<OAuthCredential>();
            mocks.oauthRefresh.mockReturnValueOnce(rotation.promise);
            const poll = new AbortController();
            const automatic = remote().refreshUsage(request, poll.signal);
            await tick();
            expect(mocks.oauthRefresh).toHaveBeenCalledOnce();
            poll.abort();
            await automatic;
            const fresh = { ...expired, access: 'new', refresh: 'new', expires: Date.now() + 3600000 };
            rotation.resolve(fresh);
            await tick();
            expect(host.values.get(work.credentialKey)).toBe(JSON.stringify(fresh));
            expect(mocks.usage).not.toHaveBeenCalled();
            expect(mocks.resetCards).not.toHaveBeenCalled();
        });

        it('skips cancelled starts and releases pending callers on dispose', async () => {
            const host = await mount();
            const poll = new AbortController();
            const cancelled = remote().refreshUsage(request, poll.signal);
            poll.abort();
            await cancelled;
            await remote().refreshUsage(request, poll.signal);
            expect(host.calls.resolved).toEqual([]);
            const pending = await pendingUsageRequests();
            const manual = remote().refreshUsage(request);
            await tick();
            host.dispose();
            expect(pending.signals.map(signal => signal.aborted)).toEqual([true, true]);
            expect((await manual).accounts[0]?.usageStatus).toBe('idle');
            expect(host.calls.resolved).toHaveLength(1);
            expect(mocks.hostLog).not.toHaveBeenCalledWith(expect.objectContaining({ phase: 'failed' }));
        });
    });

    it.each([
        'during verification',
        'during POST',
        'before retry',
        'delete rollback',
        'delete replacement',
        'cancel reauthentication'
    ] as const)('keeps the original reset POST retryable only for the same account across remounts (%s)', async timing => {
        const work = config('work', 'work');
        const host = harness({ [work.credentialKey]: oauth('work') });
        const { createResetRedeemer } = await vi.importActual<typeof ResetModule>('../src/host/reset-credits.ts');
        const verify = deferred<Response>();
        const available = () =>
            verify.resolve(
                Response.json({ available_count: 1, credits: [{ id: 'card', status: 'available', reset_type: 'codex_rate_limits' }] })
            );
        const post = deferred<Response>();
        const transport = vi
            .fn<typeof fetch>()
            .mockReturnValueOnce(verify.promise)
            .mockReturnValueOnce(post.promise)
            .mockResolvedValueOnce(Response.json({ code: 'reset' }));
        mocks.createRedeemer.mockImplementation(() => {
            const redeem = createResetRedeemer();
            return (credential, input, _fetch, current) => redeem(credential, input, transport, current);
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        let requestsDuringHandoff = 0;
        const persistGate = deferred<void>();
        host.remountAfterConfigEdit(async next => {
            host.dispose();
            if (timing === 'during verification') {
                available();
                await tick();
                requestsDuringHandoff = transport.mock.calls.length;
            }
            void new OpenAICodexAuthService(host.ctx, next);
            if (timing === 'cancel reauthentication' && host.updates.length === 1) await persistGate.promise;
            if (timing === 'delete rollback' || timing === 'delete replacement') {
                host.dispose();
                const restored = timing === 'delete rollback' ? work : config('work', 'replacement');
                if (restored !== work) host.values.set(restored.credentialKey, oauth('replacement'));
                void new OpenAICodexAuthService(host.ctx, { accounts: [restored] });
                throw new Error('Synthetic configuration write failure');
            }
        });
        const request = {
            accountLabel: 'work',
            resetScope: (await remote().snapshot()).accounts[0]?.resetScope,
            creditId: 'card',
            confirmed: true,
            idempotencyKey: '00000000-0000-4000-8000-000000000001'
        } as const;
        const first = remote().consumeReset(request);
        await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce());
        if (timing === 'during verification') await remote().refreshCatalog({ accountLabel: 'work' });
        else available();
        if (timing === 'during verification') expect(requestsDuringHandoff).toBe(1);
        await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
        if (timing === 'during POST') await remote().refreshCatalog({ accountLabel: 'work' });
        post.reject(new Error('Lost POST response'));
        const result = await first;
        expect(result).not.toHaveProperty('resetOutcome');
        expect(result.accounts[0]?.resetResult).toBe('unknown');
        expect(transport).toHaveBeenCalledTimes(2);
        expect(transport.mock.calls[1]?.[1]?.body).toBe(
            JSON.stringify({ redeem_request_id: request.idempotencyKey, credit_id: request.creditId })
        );
        const accountLabel = timing === 'before retry' ? 'office' : 'work';
        if (timing === 'before retry')
            await remote().updateAccount({ accountLabel: 'work', newLabel: accountLabel, autoRefreshLimits: false });
        if (timing === 'cancel reauthentication') {
            host.values.delete(work.credentialKey);
            const grant = deferred<OAuthCredential>();
            mocks.oauthLogin.mockImplementationOnce(async interaction => {
                interaction.notify({ type: 'device_code', userCode: 'TEST-CODE', verificationUri: 'https://auth.openai.com/codex/device' });
                return grant.promise;
            });
            const waiting = await remote().startLogin({ accountLabel, authMethod: 'device-code', reauthenticate: true });
            expect(waiting.status).toBe('waiting');
            expect(waiting.accounts[0]?.loggedIn).toBe(false);
            grant.resolve(JSON.parse(oauth('replacement')));
            await vi.waitFor(() => expect(host.updates).toHaveLength(1));
            const cancellation = remote().cancelLogin();
            const poll = remote().snapshot();
            await tick();
            persistGate.resolve();
            await vi.waitFor(() => expect(host.updates).toHaveLength(2));
            for (const snapshot of await Promise.all([cancellation, poll, remote().snapshot()])) {
                expect(snapshot.status).toBe('idle');
                expect(snapshot.accounts[0]).toMatchObject({ loggedIn: false, resetScope: request.resetScope, resetResult: 'unknown' });
            }
            expect(host.updates).toHaveLength(2);
            expect(host.updates[1]?.accounts[0]?.credentialKey).toBe(work.credentialKey);
            expect(transport).toHaveBeenCalledTimes(2);
            host.values.set(work.credentialKey, oauth('work'));
        }
        if (timing === 'delete rollback' || timing === 'delete replacement') {
            await expect(remote().deleteAccount({ accountLabel })).rejects.toThrow('OpenAI Hub operation failed');
            expect(host.updates).toEqual([{ accounts: [] }]);
            const restored = (await remote().snapshot()).accounts[0];
            expect(restored?.loggedIn).toBe(true);
            if (timing === 'delete replacement') {
                expect(restored?.resetScope).not.toBe(request.resetScope);
                expect(restored?.resetResult).toBeUndefined();
                expect((await remote().consumeReset(request)).resetOutcome).toBe('account_changed');
                expect(transport.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
                return;
            }
            expect(restored).toMatchObject({ resetScope: request.resetScope, resetResult: 'unknown' });
            expect(transport).toHaveBeenCalledTimes(2);
        }
        const retry = await remote().consumeReset({ ...request, accountLabel });
        expect(retry.accounts[0]?.resetResult).toBe('reset');
        expect(transport.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'POST']);
        expect(transport.mock.calls[2]?.[1]?.body).toBe(transport.mock.calls[1]?.[1]?.body);
    });

    it.each([
        { remount: false, same: false },
        { remount: true, same: false },
        { remount: false, same: true },
        { remount: true, same: true }
    ])('binds an uncertain reset to its original account after sign-in (remount=$remount, same=$same)', async ({ remount, same }) => {
        const work = config('work', 'original');
        const host = harness({ [work.credentialKey]: oauth('original') });
        const { createResetRedeemer } = await vi.importActual<typeof ResetModule>('../src/host/reset-credits.ts');
        let lost = true;
        const transport = vi.fn<typeof fetch>(async (_url, init) => {
            if (init?.method === 'GET')
                return Response.json({
                    available_count: 1,
                    credits: [{ id: 'shared', status: 'available', reset_type: 'codex_rate_limits' }]
                });
            if (lost) {
                lost = false;
                throw new Error('Lost POST response');
            }
            return Response.json({ code: 'reset' });
        });
        mocks.createRedeemer.mockImplementation(() => {
            const redeem = createResetRedeemer();
            return (credential, input, _fetch, current) => redeem(credential, input, transport, current);
        });
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        if (remount)
            host.remountAfterConfigEdit(next => {
                host.dispose();
                void new OpenAICodexAuthService(host.ctx, next);
            });
        const scope = (await remote().snapshot()).accounts[0]?.resetScope;
        expect(scope).toEqual(expect.any(String));
        const request = {
            accountLabel: 'work',
            creditId: 'shared',
            confirmed: true,
            idempotencyKey: '00000000-0000-4000-8000-000000000001',
            resetScope: scope
        } as const;
        expect((await remote().consumeReset(request)).accounts[0]?.resetResult).toBe('unknown');
        mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth(same ? 'original' : 'replacement')));
        await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        await remote().refreshCatalog({ accountLabel: 'work', afterLogin: true });
        const retry = await remote().consumeReset(request);
        if (same) {
            expect(retry.accounts[0]?.resetResult).toBe('reset');
            expect(transport.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'POST']);
            expect(transport.mock.calls[2]?.[1]?.body).toBe(transport.mock.calls[1]?.[1]?.body);
        } else {
            expect(transport.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
            expect(retry.resetOutcome).toBe('account_changed');
            expect(retry.accounts[0]?.resetResult).toBeUndefined();
            expect(retry.accounts[0]?.resetScope).not.toBe(scope);
        }
    });

    it('reports a changed reset account without modifying the new account or spending its credit', async () => {
        const work = config('work', 'old-account');
        const host = harness({ [work.credentialKey]: oauth('old-account') });
        const { createResetRedeemer } = await vi.importActual<typeof ResetModule>('../src/host/reset-credits.ts');
        const verify = deferred<Response>();
        const transport = vi.fn<typeof fetch>().mockReturnValue(verify.promise);
        const redeem = createResetRedeemer();
        mocks.createRedeemer.mockReturnValueOnce((credential, input, _fetch, current) => redeem(credential, input, transport, current));
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
        const reset = remote().consumeReset({
            accountLabel: 'work',
            resetScope: (await remote().snapshot()).accounts[0]?.resetScope,
            creditId: 'old-card',
            confirmed: true,
            idempotencyKey: '00000000-0000-4000-8000-000000000001'
        });
        await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce());
        mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth('new-account')));
        await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        verify.resolve(
            Response.json({ available_count: 1, credits: [{ id: 'old-card', status: 'available', reset_type: 'codex_rate_limits' }] })
        );
        expect(await reset).toMatchObject({ resetOutcome: 'account_changed' });
        expect(transport).toHaveBeenCalledOnce();
        expect(transport.mock.calls[0]?.[1]?.method).toBe('GET');
        const current = await remote().snapshot();
        expect(current).not.toHaveProperty('resetOutcome');
        expect(current.accounts[0]?.resetResult).toBeUndefined();
    });

    it('ignores late reset counts when signing in to a different account under the same label', async () => {
        const work = config('work', 'old-account');
        const host = harness({ [work.credentialKey]: oauth('old-account') });
        const pending = deferred<{ availableCount: number; cards: { id: string }[] }>();
        try {
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
            mocks.resetCards.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ availableCount: 2, cards: [] });
            const oldRequest = remote().refreshUsage({ accountLabel: 'work' });
            await tick();
            mocks.oauthLogin.mockResolvedValueOnce(JSON.parse(oauth('new-account')));
            await remote().startLogin({ accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
            await tick();
            pending.resolve({ availableCount: 7, cards: [{ id: 'old-card' }] });
            await oldRequest;
            expect(mocks.resetCards).toHaveBeenCalledTimes(2);
            expect((await remote().snapshot()).accounts[0]).toMatchObject({ usageResetCredits: 2, resetCards: [] });
        } finally {
            host.dispose();
        }
    });

    it('refreshes the reset count after confirmed redemption despite a pending poll and failed usage', async () => {
        const work = config('work', 'quota-work');
        const host = harness({ [work.credentialKey]: oauth('quota-work') }, testHome);
        const request = { accountLabel: 'work' };
        const now = Date.now();
        const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
        try {
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
            const limits = [{ name: 'Codex', usedPercent: 80, windowSeconds: 18000, resetAt: now + 60000 }];
            mocks.usage.mockResolvedValueOnce({ limits, limited: false, credits: { balance: '7', unlimited: false }, resetCredits: 9 });
            mocks.resetCards.mockResolvedValueOnce({ availableCount: 1, cards: [{ id: 'test-card' }] });
            const before = await remote().refreshUsage(request);
            expect(before.accounts[0]).toMatchObject({ usageResetCredits: 1, usageUpdatedAt: now });
            clock.mockReturnValue(now + 30000);
            const pending = deferred<{ availableCount: number; cards: { id: string }[] }>();
            mocks.resetCards.mockReturnValueOnce(pending.promise);
            const poll = remote().refreshUsage(request);
            await tick();
            expect(mocks.resetCards).toHaveBeenCalledTimes(2);

            mocks.usage.mockRejectedValueOnce(new Error('Usage unavailable'));
            mocks.resetCards.mockResolvedValueOnce({ availableCount: 0, cards: [] });
            const reset = remote().consumeReset({
                ...request,
                resetScope: before.accounts[0]?.resetScope,
                creditId: 'test-card',
                idempotencyKey: '00000000-0000-4000-8000-000000000001',
                confirmed: true
            });
            await tick();
            pending.resolve({ availableCount: 1, cards: [{ id: 'test-card' }] });
            await poll;
            const expected = {
                usageResetCredits: 0,
                usageUpdatedAt: before.accounts[0]?.usageUpdatedAt,
                usageLimits: limits,
                usageCredits: '7',
                resetCards: []
            };
            expect((await reset).accounts[0]).toMatchObject({ ...expected, resetResult: 'reset', usageStatus: 'error' });
            expect((await remote().snapshot()).accounts[0]).toMatchObject(expected);
            host.dispose();
            void new OpenAICodexAuthService(host.ctx, { accounts: [work] });
            expect((await remote().snapshot()).accounts[0]).toMatchObject(expected);
            expect(mocks.usage).toHaveBeenCalledTimes(3);
            expect(mocks.resetCards).toHaveBeenCalledTimes(3);
        } finally {
            clock.mockRestore();
            host.dispose();
        }
    });

    it('restores the last successful windows and latest credits after a Host restart and rename', async () => {
        const profile = join(testHome, 'profile');
        const cache = join(testHome, 'data', 'openai-hub');
        mkdirSync(profile);
        const work = config('work', 'quota-work');
        const neighbor = config('neighbor', 'quota-neighbor');
        const seed = { [work.credentialKey]: oauth('quota-work'), [neighbor.credentialKey]: oauth('quota-neighbor') };
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        const first = harness(seed, profile);
        const second = harness(seed, profile);
        try {
            void new OpenAICodexAuthService(first.ctx, { accounts: [work, neighbor] });
            const limits = [{ name: 'Codex', usedPercent: 42, windowSeconds: 18000, resetAt: Date.now() + 1000 }];
            mocks.usage.mockResolvedValueOnce({ limited: false, limits, credits: { hasCredits: true, unlimited: false, balance: '7' } });
            mocks.resetCards.mockResolvedValueOnce({ availableCount: 1, cards: [{ id: 'action-card-id' }] });
            await remote().refreshUsage({ accountLabel: 'work' });
            mocks.usage.mockRejectedValueOnce(new Error('Usage unavailable'));
            const failure = await remote().refreshUsage({ accountLabel: 'work' });
            expect(failure.accounts[0]).toMatchObject({ usageStatus: 'error', usageLimits: limits, usageCredits: '7' });
            mocks.usage.mockResolvedValueOnce({
                limited: false,
                limits: [],
                credits: { hasCredits: true, unlimited: false, balance: '0' }
            });
            mocks.resetCards.mockResolvedValueOnce({ availableCount: 1, cards: [{ id: 'action-card-id' }] });
            const creditsOnly = await remote().refreshUsage({ accountLabel: 'work' });
            expect(creditsOnly.accounts[0]).toMatchObject({ usageStatus: 'ready', usageLimits: limits, usageCredits: '0' });
            mocks.resetCards.mockResolvedValueOnce({ availableCount: 1, cards: [] });
            mocks.usage.mockResolvedValueOnce({ limited: false, limits, credits: undefined });
            const partial = await remote().refreshUsage({ accountLabel: 'work' });
            expect(partial.accounts[0]).toMatchObject({
                usageStatus: 'error',
                usageLimits: limits,
                usageCredits: '0',
                usageError: expect.stringContaining('incomplete credit data')
            });
            first.remountAfterConfigEdit(nextConfig => {
                first.dispose();
                void new OpenAICodexAuthService(first.ctx, nextConfig);
            });
            for (const autoRefreshLimits of [true, false]) {
                const toggled = await remote().updateAccount({ accountLabel: 'work', newLabel: 'work', autoRefreshLimits });
                expect(toggled.accounts[0]).toMatchObject({ autoRefreshLimits, usageLimits: limits });
            }
            first.dispose();

            void new OpenAICodexAuthService(second.ctx, { accounts: [{ ...work, accountLabel: 'renamed' }, neighbor] });
            const restored = await remote().snapshot();
            expect(restored.accounts).toMatchObject([
                {
                    accountLabel: 'renamed',
                    autoRefreshLimits: false,
                    usageStatus: 'ready',
                    usageLimits: limits,
                    usageCredits: '0',
                    usageResetCredits: 1,
                    resetCards: [],
                    usageUpdatedAt: partial.accounts[0]?.usageUpdatedAt
                },
                { accountLabel: 'neighbor', usageStatus: 'idle', usageLimits: [], usageUpdatedAt: 0 }
            ]);
            expect(mocks.usage).toHaveBeenCalledTimes(4);
            expect(readdirSync(profile)).toStrictEqual([]);
            const contents = readdirSync(cache).map(file => readFileSync(join(cache, file), 'utf8'));
            expect(contents).toHaveLength(1);
            expect(contents.join()).not.toMatch(/quota-work|action-card-id|credentialKey/);
            await remote().deleteAccount({ accountLabel: 'renamed' });
            expect(readdirSync(cache)).toStrictEqual([]);
        } finally {
            first.dispose();
            second.dispose();
        }
    });

    it.each(['credential_store', 'account_config'] as const)(
        'keeps the original account private and usable after a failed %s write',
        async stage => {
            const existing = config('work', 'private-existing');
            const stored = oauth('private-existing');
            const host = harness({ [existing.credentialKey]: stored });
            onTestFinished(host.dispose);
            const { OpenAICodexAuthService } = await import('../src/host/index.ts');
            void new OpenAICodexAuthService(host.ctx, { accounts: [existing] });
            const before = await remote().snapshot();
            if (stage === 'credential_store') {
                const write = vi.spyOn(host.ctx.credentials, 'set').mockRejectedValueOnce(new Error('private-store-error'));
                onTestFinished(() => write.mockRestore());
            } else host.rejectNextConfigEdit();
            mocks.oauthLogin.mockResolvedValueOnce({
                type: 'oauth',
                access: 'private-grant',
                refresh: 'private-renewal',
                accountId: 'private-new',
                expires: Date.now() + 3600000
            });
            const failed = await remote().startLogin({ accountLabel: 'personal', authMethod: 'device-code' });
            expect(failed).toMatchObject({ status: 'error', error: 'OpenAI Hub sign-in failed', accounts: before.accounts });
            expect(host.values).toEqual(new Map([[existing.credentialKey, stored]]));
            expect(host.updates).toHaveLength(0);
            expect(mocks.hostLog).toHaveBeenCalledWith(expect.objectContaining({ phase: 'failed', loginStage: stage }));
            expect(JSON.stringify([failed, await remote().snapshot(), mocks.hostLog.mock.calls])).not.toContain('private-');
        }
    );

    it('stores a successful OAuth grant privately and sanitizes provider failures', async () => {
        const host = harness();
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { OpenAICodexAuthService } = await import('../src/host/index.ts');
        void new OpenAICodexAuthService(host.ctx);
        mocks.oauthLogin.mockResolvedValueOnce({
            type: 'oauth',
            access: 'private-access',
            refresh: 'private-refresh',
            expires: Date.now() + 3_600_000,
            accountId: 'success-account'
        });
        const loggedIn = await remote().startLogin({ accountLabel: 'new-account', authMethod: 'device-code' });
        expect(loggedIn.accounts).toContainEqual(expect.objectContaining({ accountLabel: 'new-account', loggedIn: true }));
        const ref = credentialRefForAccount('device-code', 'success-account');
        expect(host.values.get(ref)).toContain('private-refresh');
        expect(JSON.stringify(loggedIn)).not.toContain('private-access');

        mocks.oauthLogin.mockRejectedValueOnce(new Error('private OAuth access-secret'));
        const failed = await remote().startLogin({ accountLabel: 'failed-account', authMethod: 'device-code' });
        await tick();
        expect(failed).toMatchObject({ status: 'error', error: 'OpenAI Hub sign-in failed' });
        expect(JSON.stringify(await remote().snapshot())).not.toContain('access-secret');
        expect(error.mock.calls.flat().join(' ')).not.toContain('access-secret');
        error.mockRestore();
    });
});
