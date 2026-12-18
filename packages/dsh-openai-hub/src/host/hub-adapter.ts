import { randomUUID } from 'node:crypto';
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
import { type OpenAIHubLogEvent, ProviderFailureCodeSchema } from '../shared/logging.ts';
import type { AccountsRuntime } from './accounts-runtime.ts';
import type { HubLogger } from './logging.ts';
import { observeRequest } from './network.ts';
import { networkDiagnostic } from './oauth-network-error.ts';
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
    ['REQUEST_HEADERS', 'could not prepare request headers'],
    ['IMAGE_OFFLOAD_REQUIRED', 'request exceeds the image size or count limit; send fewer images'],
    ['IMAGE_REQUEST_TOO_LARGE', 'an image is still too large after resizing; use a smaller image'],
    ['UNSUPPORTED_CONTENT', 'model or provider cannot handle the request content'],
    ['UNSUPPORTED_OPTION', 'provider does not support a request option'],
    ['UNSUPPORTED_REASONING_EFFORT', 'model does not support the selected reasoning effort']
]);

function failureStatus({ status, message }: LlmFailure) {
    const value = status ?? Number(/^([45]\d{2})(?:\s|:|$)/.exec(message)?.[1]);
    return Number.isInteger(value) && value >= 400 && value <= 599 ? value : undefined;
}

function failureReason({ message }: LlmFailure, detail: Partial<OpenAIHubLogEvent>): OpenAIHubLogEvent['failureReason'] {
    if (detail.httpStatus === 407 || detail.networkError === 'PROXY_AUTH_REQUIRED' || /^Proxy Authentication Required/i.test(message))
        return 'proxy_auth_required';
    if (message === 'Failed to extract accountId from token') return 'missing_account_id';
    if (message === 'No response body') return 'no_response_body';
    if (/^pi-ai stream for model .* ended pending$/.test(message)) return 'pending';
    if (/^pi-ai deferred response for model .* is not supported$/.test(message)) return 'deferred';
    if (/^(?:Unexpected end of JSON input|Unexpected token .*not valid JSON)/i.test(message)) return 'invalid_json';
    if (/^(?:terminated|premature close|(?:OpenAI Responses |Codex )?stream ended (?:before|without)\b)/i.test(message))
        return 'stream_interrupted';
    return undefined;
}

function toolFailureMessage(message: string) {
    const match = /^Tool call "([\w.-]+)": ([^\r\n]*)/.exec(message);
    if (!match) return 'model returned invalid tool arguments';
    const [, name, reason] = match;
    // V8 иногда цитирует вход прямо в первой строке, до блока Received arguments.
    const positioned = /^[^"\r\n]+ in JSON at position \d+(?: \(line \d+ column \d+\))?$/;
    const description =
        reason &&
        (positioned.test(reason) || reason === 'Tool arguments must be a JSON object' || reason === 'Unexpected end of JSON input')
            ? reason
            : 'Invalid JSON in tool arguments';
    return `Tool call "${name}": ${description}`;
}

function failureMessage(failure: LlmFailure, httpStatus: number | undefined, reason: OpenAIHubLogEvent['failureReason']) {
    const message = failure.message.replace(/^OpenAI Hub:\s+/i, '');
    if (failure.code === 'INVALID_TOOL_ARGUMENTS') return toolFailureMessage(message);
    if (failure.code === 'MALFORMED_RESPONSE') return 'model returned an invalid response';
    if (message.startsWith('Invalid Codex SSE JSON:')) return 'Invalid Codex SSE JSON';
    if (message.trim()) return message;
    const status = httpStatus && httpStatus >= 400 ? `HTTP ${httpStatus}` : '';
    const description = reason === 'proxy_auth_required' ? 'proxy authentication required' : failureDescriptions.get(failure.code);
    return [status, description].filter(Boolean).join(' - ') || 'Provider returned no error message';
}

function publicRequestFailure(failure: LlmFailure, message: string): LlmFailure {
    const { code, status, requestId, providerRetryAfterMs, offloadImages } = failure;
    return {
        code,
        message: `OpenAI Hub: ${message}`,
        ...(requestId === undefined ? {} : { requestId }),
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
                    throw new LlmError('account requires sign-in', 'MISSING_CREDENTIAL');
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
                const call = { ...options, messages, provider: ProviderRoute, model: resolved.upstreamModelId };
                return this.safeStream(() => prepared.stream(call), resolved.accountLabel);
            }
        };
    }
    private async *safeStream(open: () => AsyncIterable<StreamChunk>, accountLabel: string): AsyncIterable<StreamChunk> {
        const startedAt = Date.now();
        const request = { event: 'provider_request', requestId: randomUUID(), accountLabel } as const;
        let failed = false;
        let completed = false;
        let detail: Partial<OpenAIHubLogEvent> = { requestStage: 'before_fetch' };
        const reportFailure = async (failure: LlmFailure, failureSource: 'finish' | 'exception', exception?: Error) => {
            failed = true;
            // У WebStream обработчик finished получает причину обрыва через nextTick после ошибки чтения.
            if (detail.requestStage === 'stream') await new Promise<void>(resolve => process.nextTick(resolve));
            const failureCode = ProviderFailureCodeSchema.safeParse(failure.code);
            const httpStatus = detail.httpStatus ?? failureStatus(failure);
            const reason = failureReason(failure, { ...detail, httpStatus });
            const message = detail.message?.replace(/^OpenAI Hub:\s+(?=\S)/i, '') ?? failureMessage(failure, httpStatus, reason);
            let error = detail.error ?? exception;
            if (error && error === exception && message !== failure.message) {
                // У LlmError исходные аргументы также находятся в failure и в заголовке стека.
                const copy = LlmError.fromFailure({ code: failure.code, message }, { cause: error.cause });
                copy.name = error.name;
                if (error.stack?.includes(error.message)) copy.stack = error.stack.replace(error.message, () => message);
                error = copy;
            }
            await this.logging({
                ...request,
                ...detail,
                message,
                error,
                phase: 'failed',
                errorCode: 'request_failed',
                failureSource,
                failureCode: failureCode.success ? failureCode.data : 'other',
                failureReason: reason,
                httpStatus,
                durationMs: Date.now() - startedAt
            });
            return publicRequestFailure(failure, message);
        };
        await this.logging({ ...request, phase: 'started' });
        try {
            const stream = observeRequest(open, snapshot => {
                detail = snapshot.requestStage ? snapshot : { ...detail, ...snapshot };
            });
            for await (const chunk of stream) {
                if (chunk.type === 'finish' && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
                    const failure = await reportFailure(chunk.reason.failure, 'finish');
                    yield { ...chunk, reason: { ...chunk.reason, failure } };
                } else {
                    if (chunk.type === 'finish') completed = true;
                    yield chunk;
                }
            }
            completed = true;
        } catch (error) {
            if (error instanceof LlmError) throw LlmError.fromFailure(await reportFailure(error.failure, 'exception', error));
            const code =
                this.ctx.get('attachments')?.isAttachmentError(error) && error.code === 'IMAGE_REQUEST_TOO_LARGE'
                    ? error.code
                    : 'PI_AI_ERROR';
            const exception = error instanceof Error ? error : undefined;
            if (exception && !detail.errorCauses) detail = { ...detail, ...networkDiagnostic(exception) };
            const message = exception?.message ?? (typeof error === 'string' ? error : '');
            const failure = await reportFailure({ code, message }, 'exception', exception);
            throw LlmError.fromFailure(failure);
        } finally {
            if (!failed) await this.logging({ ...request, phase: completed ? 'completed' : 'stopped', durationMs: Date.now() - startedAt });
        }
    }
    override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
        const prepared = await this.prepareCall(options.provider, options.model, options.signal);
        yield* prepared.stream(options);
    }
}
