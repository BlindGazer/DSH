import type { Context } from '@deepseek-ai/cordis';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { RemoteNamespace, ServiceKey } from '../shared/constants/runtime.ts';
import type {
    AccountRequest,
    CatalogRequest,
    LoginRequest,
    OpenAICodexSnapshot,
    OpenAIHubRemote,
    ResetRequest,
    SaveModelsRequest,
    SubmitCallbackUrlRequest,
    UiComponentId,
    UiRenderError,
    UpdateAccountRequest,
    UsageRequest
} from '../shared/remote.ts';
export interface OpenAICodexRemoteHandlers extends OpenAIHubRemote {}
export class OpenAICodexRemoteService extends TypertRemoteService {
    constructor(
        ctx: Context,
        private readonly handlers: OpenAICodexRemoteHandlers
    ) {
        super(ctx, ServiceKey, { namespace: RemoteNamespace });
    }
    @Remote snapshot(): Promise<OpenAICodexSnapshot> {
        return this.handlers.snapshot();
    }
    @Remote startLogin(input: LoginRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.startLogin(input);
    }
    @Remote cancelLogin(): Promise<OpenAICodexSnapshot> {
        return this.handlers.cancelLogin();
    }
    @Remote retryLogin(): Promise<OpenAICodexSnapshot> {
        return this.handlers.retryLogin();
    }
    @Remote submitCallbackUrl(input: SubmitCallbackUrlRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.submitCallbackUrl(input);
    }
    @Remote updateAccount(input: UpdateAccountRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.updateAccount(input);
    }
    @Remote deleteAccount(input: AccountRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.deleteAccount(input);
    }
    @Remote refreshCatalog(input: CatalogRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.refreshCatalog(input);
    }
    @Remote refreshUsage(input: UsageRequest, signal?: AbortSignal): Promise<OpenAICodexSnapshot> {
        return this.handlers.refreshUsage(input, signal);
    }
    @Remote saveModels(input: SaveModelsRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.saveModels(input);
    }
    @Remote consumeReset(input: ResetRequest): Promise<OpenAICodexSnapshot> {
        return this.handlers.consumeReset(input);
    }
    @Remote reportUiError(error: UiRenderError): Promise<true> {
        return this.handlers.reportUiError(error);
    }
    @Remote reportUiReady(componentId: UiComponentId): Promise<true> {
        return this.handlers.reportUiReady(componentId);
    }
}
