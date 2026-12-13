import type { Context } from '@deepseek-ai/cordis';
import type {
    GenerateOptions,
    LlmFailure,
    LlmModelInfo,
    LlmResolvedModelInfo,
    PreparedAdapterCall,
    StreamChunk
} from '@deepseek-ai/dsh-llm';
import { LlmAdapter, LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm';
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai';
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import { accountName } from '../shared/accountIdentity.ts';
import { type AccountConfig, duplicateModelIds, modelName, splitModelId } from '../shared/accounts.ts';
import { ProviderRoute } from '../shared/constants/runtime.ts';
import type { AccountsRuntime } from './accounts-runtime.ts';
import type { HubLogger } from './logging.ts';
import { createCodexProvider } from './provider.ts';

const failureDescriptions = new Map([
    ['ABORTED', 'request was cancelled'],
    ['AUTH', 'OpenAI rejected authorization; sign in again or check account access'],
    ['MISSING_CREDENTIAL', 'account requires sign-in'],
    ['QUOTA_EXCEEDED', 'ChatGPT usage quota was reached'],
    ['RATE_LIMIT', 'OpenAI rate limit was reached'],
    ['TIMEOUT', 'request or response stream timed out'],
    ['TRANSPORT', 'network connection failed or was interrupted'],
    ['SERVER', 'OpenAI or the gateway reported a server error'],
    ['INVALID_REQUEST', 'OpenAI rejected the request'],
    ['CONTEXT_WINDOW_EXCEEDED', 'request exceeds the model context window'],
    ['EMPTY_RESPONSE', 'model returned an empty response'],
    ['STREAM_CLOSED', 'response stream closed before completion'],
    ['INVALID_TOOL_ARGUMENTS', 'model returned invalid tool arguments'],
    ['MALFORMED_RESPONSE', 'model returned an invalid response'],
    ['REQUEST_HEADERS', 'could not prepare request headers'],
    ['IMAGE_OFFLOAD_REQUIRED', 'request exceeds the image size or count limit; send fewer images'],
    ['IMAGE_REQUEST_TOO_LARGE', 'an image is still too large after resizing; use a smaller image'],
    ['UNSUPPORTED_CONTENT', 'model or provider cannot handle the request content'],
    ['UNSUPPORTED_OPTION', 'provider does not support a request option'],
    ['UNSUPPORTED_REASONING_EFFORT', 'model does not support the selected reasoning effort']
]);

function publicRequestFailure({ code, status, message, providerRetryAfterMs, offloadImages }: LlmFailure): LlmFailure {
    // Ответ провайдера может содержать токены или данные запроса, поэтому наружу идут только готовые описания и HTTP-статус.
    const httpStatus = status ?? Number(/^([45]\d{2})(?:\s|:|$)/.exec(message)?.[1]);
    const statusLabel = Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599 ? `HTTP ${httpStatus}` : '';
    const description =
        failureDescriptions.get(code) ??
        (/^Failed to extract accountId from token$/.test(message) ? 'cannot identify the account; sign in again' : undefined) ??
        (/^No response body$/.test(message) ? 'server returned no response body' : undefined);
    const detail = [statusLabel, description].filter(Boolean).join(' - ');
    return {
        code,
        message: `OpenAI Hub request failed: ${detail || 'provider did not return a recognized error reason'}`,
        ...(status === undefined ? {} : { status }),
        ...(providerRetryAfterMs === undefined ? {} : { providerRetryAfterMs }),
        ...(offloadImages === undefined ? {} : { offloadImages })
    };
}

function publishedModels(account: Pick<AccountConfig, 'accountLabel' | 'displayName' | 'models'>): LlmModelInfo[] {
    const prefix = accountName(account);
    const restored = duplicateModelIds(account.models);
    // Исходное имя может совпасть с псевдонимом следующей модели из старых настроек.
    while (restored.size) {
        const conflicts = duplicateModelIds(account.models, restored);
        if (!conflicts.size) break;
        for (const id of conflicts) restored.add(id);
    }
    return account.models
        .filter(model => model.enabled)
        .map(model => ({
            provider: ProviderRoute,
            id: `${account.accountLabel}/${model.id}`,
            name: `${prefix}/${restored.has(model.id) ? model.id : modelName(model)}`
        }));
}

export class HubAdapter extends LlmAdapter {
    constructor(
        private readonly ctx: Context,
        private readonly runtime: AccountsRuntime,
        private readonly logging: HubLogger
    ) {
        super();
    }
    override providerInfo() {
        return { id: ProviderRoute, name: 'OpenAI Hub' };
    }
    override providerRetryPolicy() {
        return resolveRetryPolicy(undefined, 'openai-hub.retryPolicy');
    }
    override async listModels(): Promise<readonly LlmModelInfo[]> {
        const snapshot = await this.runtime.snapshot();
        return snapshot.accounts.filter(account => account.loggedIn).flatMap(publishedModels);
    }
    private resolve(id: string) {
        const { accountLabel, upstreamModelId } = splitModelId(id);
        const account = this.runtime.find(accountLabel);
        const published = publishedModels(account.config).find(model => model.id === id);
        if (!published) throw new LlmError('Stale OpenAI Hub model; select a current model', 'MODEL_UNSUPPORTED');
        // Внутренний снимок вызова не регистрирует аккаунт как отдельный маршрут и не разделяет состояние параллельных запросов.
        const profile: ResolvedPiAiProviderProfile = {
            provider: ProviderRoute,
            displayName: 'OpenAI Hub',
            reasoning: 'medium',
            streamIdleTimeoutMs: 300000,
            maxRequestImageBytes: 20971520,
            maxRequestImages: 50,
            imageOffloadCountQuantum: 10,
            requestImagePixelBudget: 4194304,
            // Не задаем maxImageBytes: явный предел заменил бы более строгий лимит из каталога.
            requestImageBudgetCount: 20,
            retryPolicy: this.providerRetryPolicy(),
            piProvider: createCodexProvider(account.catalog, account.config.models),
            modelErrors: new Map(),
            configuredMaxTokens: new Map()
        };
        const profiles = new Map([[ProviderRoute, profile]]);
        const adapter = new PiAiAdapter({
            profiles: () => profiles,
            auth: {
                credentials: {
                    async read() {
                        return undefined;
                    },
                    async list() {
                        return [];
                    },
                    async modify() {
                        return undefined;
                    },
                    async delete() {}
                },
                authContext: {
                    async env() {
                        return undefined;
                    },
                    async fileExists() {
                        return false;
                    }
                }
            },
            resolveApiKey: async () => {
                try {
                    return (await this.runtime.credentials.valid(account.config, () => this.runtime.current(account, accountLabel))).access;
                } catch {
                    throw new LlmError('OpenAI Hub account requires sign-in', 'MISSING_CREDENTIAL');
                }
            },
            resolveAttachments: () => this.ctx.get('attachments')
        });
        return { account, accountLabel, upstreamModelId, adapter, published };
    }
    override imageRequestPricing(provider: string, model: string): ReturnType<LlmAdapter['imageRequestPricing']> {
        if (provider !== ProviderRoute) return undefined;
        let resolved: ReturnType<HubAdapter['resolve']>;
        try {
            resolved = this.resolve(model);
        } catch {
            // История может ссылаться на отключенную модель или удаленную учетную запись.
            return undefined;
        }
        return resolved.adapter.imageRequestPricing(ProviderRoute, resolved.upstreamModelId);
    }
    override imageRequestTarget(
        _provider: string,
        model: string,
        image: Parameters<LlmAdapter['imageRequestTarget']>[2]
    ): ReturnType<LlmAdapter['imageRequestTarget']> {
        const resolved = this.resolve(model);
        return resolved.adapter.imageRequestTarget(ProviderRoute, resolved.upstreamModelId, image);
    }
    override async resolveModel(_provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
        const resolved = this.resolve(model);
        const metadata = await resolved.adapter.resolveModel(ProviderRoute, resolved.upstreamModelId, signal);
        return { ...metadata, ...resolved.published };
    }
    override async prepareCall(_provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
        const resolved = this.resolve(model);
        const prepared = await resolved.adapter.prepareCall(ProviderRoute, resolved.upstreamModelId, signal);
        return {
            model: { ...prepared.model, ...resolved.published },
            stream: options => {
                if (!this.runtime.current(resolved.account, resolved.accountLabel))
                    throw new LlmError('Stale OpenAI Hub account', 'MODEL_UNSUPPORTED');
                // Pi сверяет источник с исходным ID. Восстанавливаем его только для истории той же модели того же аккаунта.
                const messages = options.messages.map(message => {
                    if (
                        message.role !== 'assistant' ||
                        message.source.provider !== ProviderRoute ||
                        message.source.model !== model ||
                        message.source.replayState === undefined
                    )
                        return message;
                    return { ...message, source: { ...message.source, model: resolved.upstreamModelId } };
                });
                return this.safeStream(
                    prepared.stream({ ...options, messages, provider: ProviderRoute, model: resolved.upstreamModelId }),
                    resolved.accountLabel
                );
            }
        };
    }
    private async *safeStream(stream: AsyncIterable<StreamChunk>, accountLabel: string): AsyncIterable<StreamChunk> {
        const startedAt = Date.now();
        let failed = false;
        await this.logging({ event: 'provider_request', phase: 'started', accountLabel });
        try {
            for await (const chunk of stream) {
                if (chunk.type === 'finish' && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
                    failed = true;
                    const failure = chunk.reason.failure;
                    await this.logging({
                        event: 'provider_request',
                        phase: 'failed',
                        errorCode: 'request_failed',
                        durationMs: Date.now() - startedAt,
                        accountLabel
                    });
                    yield {
                        ...chunk,
                        reason: {
                            ...chunk.reason,
                            failure: publicRequestFailure(failure)
                        }
                    };
                } else yield chunk;
            }
            if (!failed)
                await this.logging({
                    event: 'provider_request',
                    phase: 'completed',
                    durationMs: Date.now() - startedAt,
                    accountLabel
                });
        } catch (error) {
            await this.logging({
                event: 'provider_request',
                phase: 'failed',
                errorCode: 'request_failed',
                durationMs: Date.now() - startedAt,
                accountLabel
            });
            if (error instanceof LlmError) throw LlmError.fromFailure(publicRequestFailure(error.failure));
            const code =
                this.ctx.get('attachments')?.isAttachmentError(error) && error.code === 'IMAGE_REQUEST_TOO_LARGE'
                    ? error.code
                    : 'PI_AI_ERROR';
            throw LlmError.fromFailure(publicRequestFailure({ code, message: error instanceof Error ? error.message : '' }));
        }
    }
    override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
        const prepared = await this.prepareCall(options.provider, options.model, options.signal);
        yield* prepared.stream(options);
    }
}
