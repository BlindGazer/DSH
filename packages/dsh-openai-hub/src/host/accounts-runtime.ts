import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import type { ConfigEditor } from '@deepseek-ai/dsh-config-editor';
import type { ProviderAuthInteraction } from '@earendil-works/pi-ai';
import type { z } from 'zod';
import { type AccountErrors, accountErrors } from '../shared/accountIdentity.ts';
import {
    type AccountConfig,
    AccountConfigSchema,
    type AuthMethod,
    Config,
    duplicateModelIds,
    modelName,
    reconcileModels
} from '../shared/accounts.ts';
import { parseCallbackUrl } from '../shared/callbackUrl.ts';
import { catalogFallbackError, catalogStorageError } from '../shared/constants/catalog-errors.ts';
import { DuplicateAccountLoginError } from '../shared/constants/oauth-errors.ts';
import { credentialRefForAccount, PackageId } from '../shared/constants/runtime.ts';
import type { OpenAIHubLogEvent } from '../shared/logging.ts';
import type {
    AccountRequest,
    AccountSnapshot,
    CatalogRequest,
    LoginRequest,
    OpenAICodexSnapshot,
    ResetRequest,
    SaveModelsRequest,
    SubmitCallbackUrlRequest,
    UpdateAccountRequest,
    UsageRequest
} from '../shared/remote.ts';
import {
    AccountRequestSchema,
    CatalogRequestSchema,
    LoginRequestSchema,
    ResetRequestSchema,
    SaveModelsRequestSchema,
    SnapshotSchema,
    SubmitCallbackUrlRequestSchema,
    UpdateAccountRequestSchema,
    UsageRequestSchema
} from '../shared/remote.ts';
import { loginBrowser } from './browser-login.ts';
import { BrowserLoginError } from './browser-login-error.ts';
import { catalogForIds, localCatalog, mergeCatalog, requestCatalog } from './catalog.ts';
import { AccountCredentials, type OAuthCredential, OAuthCredentialSchema } from './credentials.ts';
import type { HubLogger } from './logging.ts';
import { hubFetch, withHubNetwork } from './network.ts';
import { withOAuthNetworkDiagnostics } from './oauth-network-diagnostics.ts';
import { oauthNetworkFailure } from './oauth-network-error.ts';
import { type CodexModel, createCodexProvider } from './provider.ts';
import { createResetRedeemer, requestResetCredits } from './reset-credits.ts';
import { requestCodexUsage, UsageRequestError } from './usage.ts';
import { UsageCache } from './usage-cache.ts';

interface LoginStatus {
    status: OpenAICodexSnapshot['status'];
    deviceCode: string;
    verificationUri: string;
    callbackUrlRequested: boolean;
    retryAvailable?: boolean;
    loginErrors?: AccountErrors;
    error: string;
}
interface LoginAttempt {
    controller: AbortController;
    accountLabel: string;
    authMethod: AuthMethod;
    cancelled: boolean;
    committing?: PromiseWithResolvers<void>;
}
// При смене конфигурации Loader создает новый экземпляр внутри транзакции HMR.
interface ConfigEdit {
    current: AccountsRuntime;
    readonly previousAccounts: Map<string, AccountRuntime>;
    readonly finished: Promise<void>;
    readonly settled: Promise<void>;
}
const configEdit = new AsyncLocalStorage<ConfigEdit>();
const loginAttempts = new WeakMap<Context, LoginAttempt>();
const loginStatuses = new WeakMap<Context, LoginStatus>();
interface UsageFlight {
    owner: AccountsRuntime;
    account: AccountRuntime;
    readonly controller: AbortController;
    readonly consumers: Map<() => void, boolean>;
}

export interface AccountRuntime {
    config: AccountConfig;
    catalog: CodexModel[];
    view: AccountSnapshot;
    active: boolean;
    redeem: ReturnType<typeof createResetRedeemer>;
    usageFlight?: UsageFlight | undefined;
    catalogFlight?: Promise<string | undefined> | undefined;
}
function cancelUsage(account: AccountRuntime): void {
    const flight = account.usageFlight;
    if (!flight) return;
    account.usageFlight = undefined;
    flight.controller.abort();
    for (const release of flight.consumers.keys()) release();
}

function initialUsage(cache: UsageCache, key: string) {
    const cached = cache.read(key);
    return {
        usageStatus: cached?.usageUpdatedAt ? ('ready' as const) : ('idle' as const),
        usageLimited: false,
        usageLimits: [],
        usageCredits: '',
        usageCreditsUnlimited: false,
        usageUpdatedAt: 0,
        usageError: '',
        ...cached
    };
}
function runtime(config: AccountConfig, cache: UsageCache): AccountRuntime {
    const catalog = config.catalogLoaded
        ? catalogForIds([...localCatalog().map(model => model.id), ...config.models.map(model => model.id)]).map(model => ({
              ...model,
              ...config.catalogMetadata.find(metadata => metadata.id === model.id)
          }))
        : localCatalog();
    const models = reconcileModels(
        config.models,
        catalog.map(model => model.id)
    );
    return {
        config: { ...config, models },
        catalog,
        active: true,
        redeem: createResetRedeemer(),
        view: {
            accountLabel: config.accountLabel,
            authMethod: config.authMethod,
            autoRefreshLimits: config.autoRefreshLimits,
            models,
            catalogStatus: config.catalogLoaded ? 'ready' : 'fallback',
            catalogError: '',
            loggedIn: false,
            expiresAt: 0,
            ...initialUsage(cache, config.credentialKey),
            // Случайная метка для подтверждения сброса. Не передаём клиенту ID аккаунта или ключ хранилища.
            resetScope: randomUUID(),
            resetCards: [],
            resetCardsStatus: 'idle'
        }
    };
}
type CatalogFailure = 'catalog_failed' | 'storage_failed';
function catalogDiagnostic(code: CatalogFailure, loaded?: boolean) {
    if (code === 'storage_failed') return catalogStorageError;
    return loaded ? 'OpenAI Hub catalog refresh failed; retained previous models' : catalogFallbackError;
}

// При откате редактор может восстановить запись в другом Host. Не переносим ожидание без запроса.
function interruptAccountRequests(account: AccountRuntime): void {
    cancelUsage(account);
    account.catalogFlight = undefined;
    if (account.view.catalogStatus === 'fallback') {
        account.view.catalogStatus = 'error';
        account.view.catalogError = catalogDiagnostic('catalog_failed', account.config.catalogLoaded);
    }
}

function profileDirectory(ctx: Context): string | undefined {
    if (!('profileContext' in ctx)) return undefined;
    const profile = ctx.profileContext;
    return profile && typeof profile === 'object' && 'dir' in profile && typeof profile.dir === 'string' ? profile.dir : undefined;
}

export class AccountsRuntime {
    readonly credentials: AccountCredentials;
    accounts: AccountRuntime[];
    private disposed = false;
    private replacement?: AccountsRuntime;
    private remounting: Promise<void> | undefined;
    private pendingMutation?: Promise<void>;
    private mutation = Promise.resolve();
    private loginGeneration = 0;
    private loginController?: AbortController;
    private readonly login: LoginStatus;
    private submitManualCode: ((url: string) => void) | undefined;
    private retryOAuthTokenExchange: (() => void) | undefined;
    constructor(
        private readonly ctx: Context,
        config: z.infer<typeof Config>,
        private readonly localLogger: HubLogger,
        private readonly usageCache = new UsageCache(profileDirectory(ctx))
    ) {
        this.credentials = new AccountCredentials(ctx);
        this.login = loginStatuses.get(ctx) ?? {
            status: 'idle',
            deviceCode: '',
            verificationUri: '',
            callbackUrlRequested: false,
            retryAvailable: false,
            error: ''
        };
        loginStatuses.set(ctx, this.login);
        this.accounts = config.accounts.map(account => runtime(account, this.usageCache));
        ctx.effect(
            () => () => {
                this.disposed = true;
                // При собственной записи настройки новый экземпляр заберет незавершенные запросы до выхода из persist.
                const edit = configEdit.getStore();
                if (edit?.current === this) this.remounting = edit.finished;
                if (!this.remounting) {
                    for (const account of this.accounts) cancelUsage(account);
                }
                this.loginGeneration++;
                this.loginController?.abort();
                this.retryOAuthTokenExchange = undefined;
                const attempt = loginAttempts.get(this.ctx);
                if (attempt && !attempt.committing) {
                    attempt.cancelled = true;
                    Object.assign(this.login, {
                        status: 'idle',
                        deviceCode: '',
                        verificationUri: '',
                        callbackUrlRequested: false,
                        retryAvailable: false,
                        error: ''
                    });
                }
                void this.logging({ event: 'plugin', phase: 'stopped' });
            },
            'openai-hub: cancel stale operations'
        );
    }
    // При откате редактор может заменить Host повторно до завершения исходного вызова.
    private get latest(): AccountsRuntime {
        return this.replacement?.latest ?? this;
    }
    get logging(): HubLogger {
        return this.replacement?.logging ?? this.localLogger;
    }
    current(account: AccountRuntime, label = account.config.accountLabel): boolean {
        return !this.disposed && account.active && this.accounts.includes(account) && account.config.accountLabel === label;
    }
    private activeAccount(label: string): AccountRuntime | undefined {
        return this.disposed ? undefined : this.accounts.find(item => item.config.accountLabel === label && item.active);
    }
    find(label: string): AccountRuntime {
        const account = this.activeAccount(label);
        if (!account) throw new Error('Stale OpenAI Hub account; select a current model');
        return account;
    }
    private serialized<T>(operation: () => Promise<T>): Promise<T> {
        const result = this.mutation.then(operation);
        this.mutation = result.then(
            () => undefined,
            () => undefined
        );
        return result;
    }
    private async persist(accounts: readonly AccountConfig[], restore?: AccountRuntime): Promise<AccountsRuntime> {
        const config = Config.parse({ accounts });
        const editor: ConfigEditor | undefined = this.ctx.get('configEditor');
        const entry = editor?.entries().find(row => row.options.name === PackageId);
        if (!editor || !entry) throw new Error('OpenAI Hub configuration cannot be saved');
        const finished = Promise.withResolvers<void>();
        const edit: ConfigEdit = { current: this, previousAccounts: new Map(), finished: finished.promise, settled: this.mutation };
        // Отмена входа возвращает прежний ключ отдельной записью, когда в текущем Host его уже нет.
        if (restore) edit.previousAccounts.set(restore.config.credentialKey, restore);
        try {
            await configEdit.run(edit, () => editor.edit(entry, () => config));
        } finally {
            edit.previousAccounts.clear();
            edit.current.finishHandoff();
            finished.resolve();
            // После смены ID или её отката первый каталог может остаться без запроса в новом Host.
            if (edit.current !== this && !loginAttempts.get(this.ctx)?.committing) edit.current.refreshMissingCatalogs();
        }
        return edit.current;
    }
    // Передача состояния при HMR обращается к экземпляру предыдущей версии класса.
    finishHandoff(): void {
        this.remounting = undefined;
        if (this.disposed) {
            for (const account of this.accounts) cancelUsage(account);
        }
    }
    initializeCatalogs(): void {
        const edit = configEdit.getStore();
        if (!edit) {
            this.refreshMissingCatalogs();
            return;
        }
        const source = edit.current;
        this.pendingMutation = edit.settled;
        source.replacement = this;
        edit.current = this;
        // При откате удаления промежуточный Host уже не содержит запись. Храним её до завершения транзакции.
        for (const previous of source.accounts) edit.previousAccounts.set(previous.config.credentialKey, previous);
        for (const account of this.accounts) {
            const previous = edit.previousAccounts.get(account.config.credentialKey);
            if (!previous) continue;
            // Отправленный сброс сохраняет ключ и карту при переименовании той же учётной записи.
            account.redeem = previous.redeem;
            account.view.resetScope = previous.view.resetScope;
            if (previous.view.resetResult) account.view.resetResult = previous.view.resetResult;
            // Сохранённый список не означает успех последнего запроса: клиент мог ещё не прочитать итог входа.
            account.view.catalogStatus = previous.view.catalogStatus;
            account.view.catalogError = previous.view.catalogError;
            if (!previous.active || account.config.accountLabel !== previous.config.accountLabel) continue;
            if (previous.catalogFlight) {
                account.catalogFlight = previous.catalogFlight;
                previous.catalogFlight = undefined;
            }
            const flight = previous.usageFlight;
            if (!flight) continue;
            previous.usageFlight = undefined;
            account.usageFlight = flight;
            flight.owner = this;
            flight.account = account;
        }
        source.finishHandoff();
    }
    private refreshMissingCatalogs(): void {
        if (this.disposed) return;
        for (const account of this.accounts) {
            if (account.view.catalogStatus === 'fallback' && !account.catalogFlight)
                void this.refreshCatalog({ accountLabel: account.config.accountLabel, afterLogin: true }).catch(() => undefined);
        }
    }
    private removeCachedUsage(key: string): void {
        try {
            this.usageCache.delete(key);
        } catch {
            this.diagnostic('Unable to remove cached usage');
        }
    }
    private diagnostic(_message: string): void {
        void this.logging({
            event: 'plugin',
            phase: 'failed',
            errorCode: 'request_failed'
        });
    }
    private waitForOAuthRetry(error: BrowserLoginError, signal?: AbortSignal): Promise<void> {
        return new Promise(resolve => {
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                signal?.removeEventListener('abort', finish);
                this.retryOAuthTokenExchange = undefined;
                resolve();
            };
            this.retryOAuthTokenExchange = () => {
                Object.assign(this.login, { status: 'starting', retryAvailable: false, error: '' });
                finish();
            };
            Object.assign(this.login, {
                status: 'error',
                retryAvailable: true,
                error: error.message
            });
            signal?.addEventListener('abort', finish, { once: true });
            if (signal?.aborted) finish();
        });
    }
    async snapshot(): Promise<OpenAICodexSnapshot> {
        // Ответ отмены и одновременный опрос не должны показать временный аккаунт между записью и откатом.
        const committing = loginAttempts.get(this.ctx)?.committing;
        if (committing) await committing.promise;
        for (const account of this.accounts) {
            if (this.replacement) break;
            const credential = await this.credentials.read(account.config);
            if (account.active) {
                account.view.loggedIn = Boolean(credential);
                account.view.expiresAt = credential?.expires ?? 0;
            }
        }
        return this.replacement ? this.replacement.snapshot() : this.currentSnapshot();
    }
    private currentSnapshot(): OpenAICodexSnapshot {
        return SnapshotSchema.parse({
            ...this.login,
            accounts: this.accounts
                .filter(account => account.active)
                .map(account => ({
                    ...account.view,
                    usageStatus: account.usageFlight ? 'loading' : account.view.usageStatus,
                    accountLabel: account.config.accountLabel,
                    ...(account.config.displayName ? { displayName: account.config.displayName } : {}),
                    autoRefreshLimits: account.config.autoRefreshLimits,
                    models: account.config.models
                }))
        });
    }
    async startLogin(input: LoginRequest): Promise<OpenAICodexSnapshot> {
        const request = LoginRequestSchema.parse(input);
        const existingAccount = this.accounts.find(account => account.config.accountLabel === request.accountLabel);
        if (!request.reauthenticate) {
            const loginErrors = accountErrors(
                request,
                this.accounts.map(account => account.config)
            );
            if (loginErrors) return { ...(await this.snapshot()), loginErrors, status: 'error', error: '' };
        }
        if (request.reauthenticate && !existingAccount) throw new Error('OpenAI Hub account no longer exists');
        if (existingAccount && existingAccount.config.authMethod !== request.authMethod)
            throw new Error('OpenAI Hub account authentication method cannot be changed during sign-in');
        const previousAttempt = loginAttempts.get(this.ctx);
        if (previousAttempt) {
            previousAttempt.cancelled = true;
            previousAttempt.controller.abort();
        }
        this.loginController?.abort();
        const generation = ++this.loginGeneration;
        const controller = new AbortController();
        const attempt: LoginAttempt = {
            controller,
            accountLabel: request.accountLabel,
            authMethod: request.authMethod,
            cancelled: false
        };
        loginAttempts.set(this.ctx, attempt);
        this.loginController = controller;
        delete this.login.loginErrors;
        this.retryOAuthTokenExchange = undefined;
        Object.assign(this.login, {
            status: 'starting',
            deviceCode: '',
            verificationUri: '',
            callbackUrlRequested: false,
            retryAvailable: false,
            error: ''
        });
        const oauth = createCodexProvider().auth.oauth;
        if (!oauth) throw new Error('OpenAI Hub OAuth unavailable');
        const loginAttemptId = randomUUID();
        let observedFailure: OpenAIHubLogEvent | undefined;
        let accountStage: OpenAIHubLogEvent['loginStage'];
        const report = (event: OpenAIHubLogEvent) => {
            if (event.phase === 'failed') observedFailure = event;
            else if (event.phase === 'started' && event.loginStage === 'token_exchange') observedFailure = undefined;
            void this.logging({ ...event, loginAttemptId, accountLabel: request.accountLabel, authMethod: request.authMethod });
        };
        const invokeLogin =
            request.authMethod === 'browser-oauth'
                ? (interaction: ProviderAuthInteraction) =>
                      loginBrowser(interaction, hubFetch, report, (error, signal) => this.waitForOAuthRetry(error, signal))
                : oauth.login;
        const login = (interaction: ProviderAuthInteraction) =>
            withOAuthNetworkDiagnostics(() => withHubNetwork(() => invokeLogin(interaction)), report);
        report({ event: 'login', phase: 'started', diagnosticVersion: 3 });
        let notifyReady: (() => void) | undefined;
        const ready = new Promise<void>(resolve => {
            notifyReady = resolve;
        });
        const current = () => !this.disposed && !controller.signal.aborted && generation === this.loginGeneration;
        const operation = (async () => {
            try {
                const credential = OAuthCredentialSchema.parse(
                    await login({
                        signal: controller.signal,
                        notify: info => {
                            if (!current()) return;
                            if (info.type === 'device_code') {
                                const url = new URL(info.verificationUri);
                                if (url.protocol !== 'https:' || url.hostname !== 'auth.openai.com')
                                    throw new Error('Invalid OpenAI authorization URL');
                                Object.assign(this.login, {
                                    status: 'waiting',
                                    deviceCode: info.userCode,
                                    verificationUri: url.toString()
                                });
                                void this.logging({
                                    event: 'login',
                                    phase: 'device_code_received',
                                    accountLabel: request.accountLabel,
                                    authMethod: request.authMethod
                                });
                                notifyReady?.();
                            } else if (info.type === 'auth_url') {
                                const url = new URL(info.url);
                                if (url.protocol !== 'https:' || url.hostname !== 'auth.openai.com')
                                    throw new Error('Invalid OpenAI authorization URL');
                                Object.assign(this.login, { status: 'waiting', deviceCode: '', verificationUri: url.toString() });
                                void this.logging({
                                    event: 'login',
                                    phase: 'authorization_url_received',
                                    accountLabel: request.accountLabel,
                                    authMethod: request.authMethod
                                });
                                // Снимок возвращается после появления поля ручной вставки callback.
                            }
                        },
                        prompt: async prompt => {
                            if (prompt.type === 'select') return request.authMethod === 'device-code' ? 'device_code' : 'browser';
                            if (prompt.type === 'manual_code' && request.authMethod === 'browser-oauth') {
                                const signal = controller.signal;
                                Object.assign(this.login, { status: 'waiting', callbackUrlRequested: true });
                                void this.logging({ event: 'login', phase: 'waiting', authMethod: request.authMethod });
                                notifyReady?.();
                                return new Promise<string>((resolve, reject) => {
                                    const abort = () => {
                                        this.submitManualCode = undefined;
                                        Object.assign(this.login, { callbackUrlRequested: false });
                                        reject(new Error('OpenAI Hub browser authorization ended'));
                                    };
                                    this.submitManualCode = url => {
                                        signal.removeEventListener('abort', abort);
                                        this.submitManualCode = undefined;
                                        Object.assign(this.login, {
                                            status: 'starting',
                                            callbackUrlRequested: false,
                                            verificationUri: '',
                                            deviceCode: ''
                                        });
                                        resolve(url);
                                    };
                                    if (signal.aborted) abort();
                                    else signal.addEventListener('abort', abort, { once: true });
                                });
                            }
                            throw new Error('OpenAI Hub OAuth interaction unsupported');
                        }
                    })
                );
                await this.serialized(async () => {
                    if (!current()) return;
                    if (existingAccount && !this.current(existingAccount, request.accountLabel)) throw new Error('Stale account');
                    // Пока пользователь подтверждал вход, имя или метку могла занять другая запись.
                    const loginErrors = accountErrors(
                        existingAccount?.config ?? request,
                        this.accounts.map(account => account.config),
                        existingAccount?.config.accountLabel
                    );
                    if (loginErrors) {
                        Object.assign(this.login, {
                            status: 'error',
                            loginErrors,
                            deviceCode: '',
                            verificationUri: '',
                            callbackUrlRequested: false,
                            error: ''
                        });
                        return;
                    }
                    const previousConfig = existingAccount?.config;
                    const config: AccountConfig = existingAccount
                        ? { ...existingAccount.config, credentialKey: credentialRefForAccount(request.authMethod, credential.accountId) }
                        : AccountConfigSchema.parse({
                              ...(request.displayName ? { displayName: request.displayName } : {}),
                              accountLabel: request.accountLabel,
                              authMethod: request.authMethod,
                              credentialKey: credentialRefForAccount(request.authMethod, credential.accountId)
                          });
                    if (
                        this.accounts.some(account => account !== existingAccount && account.config.credentialKey === config.credentialKey)
                    ) {
                        Object.assign(this.login, {
                            status: 'error',
                            deviceCode: '',
                            verificationUri: '',
                            callbackUrlRequested: false,
                            retryAvailable: false,
                            error: DuplicateAccountLoginError
                        });
                        await this.logging({
                            event: 'login',
                            phase: 'failed',
                            state: 'error',
                            loginStage: 'account_conflict',
                            errorCode: 'validation_failed',
                            loginAttemptId,
                            accountLabel: request.accountLabel,
                            authMethod: request.authMethod
                        });
                        return;
                    }
                    accountStage = 'credential_store';
                    const previousCredential = previousConfig ? await this.credentials.read(previousConfig) : undefined;
                    const previousTargetCredential =
                        config.credentialKey === previousConfig?.credentialKey ? previousCredential : await this.credentials.read(config);
                    await this.credentials.store(
                        config,
                        credential,
                        current,
                        Boolean(existingAccount && previousConfig?.credentialKey === config.credentialKey)
                    );
                    // Новая авторизация может сохранить прежний ключ, но ответ старого запроса уже неактуален.
                    if (existingAccount) interruptAccountRequests(existingAccount);
                    const previousAccounts = this.accounts.map(account => account.config);
                    attempt.committing = Promise.withResolvers<void>();
                    accountStage = 'account_config';
                    let owner: AccountsRuntime;
                    try {
                        owner = await this.persist(
                            this.accounts
                                .map(account => (account === existingAccount ? config : account.config))
                                .concat(existingAccount ? [] : [config])
                        );
                    } catch {
                        if (previousTargetCredential) await this.credentials.store(config, previousTargetCredential, () => true, true);
                        else await this.credentials.delete(config);
                        if (!attempt.cancelled && !current())
                            Object.assign(this.login, {
                                status: 'error',
                                deviceCode: '',
                                verificationUri: '',
                                callbackUrlRequested: false,
                                error: 'OpenAI Hub sign-in failed'
                            });
                        throw new Error('OpenAI Hub account could not be saved');
                    }
                    if (attempt.cancelled) {
                        let configRestored = true;
                        let credentialRestored = true;
                        try {
                            await owner.persist(previousAccounts, existingAccount);
                        } catch {
                            configRestored = false;
                            this.diagnostic('Unable to restore account configuration after cancelled sign-in');
                        }
                        if (configRestored) {
                            try {
                                if (previousTargetCredential)
                                    await this.credentials.store(config, previousTargetCredential, () => true, true);
                                else await this.credentials.delete(config);
                            } catch {
                                credentialRestored = false;
                                this.diagnostic('Unable to restore account credential after cancelled sign-in');
                            }
                        } else {
                            credentialRestored = false;
                            this.diagnostic('Preserving the new credential because account configuration rollback failed');
                        }
                        Object.assign(this.login, {
                            status: configRestored && credentialRestored ? 'idle' : 'error',
                            deviceCode: '',
                            verificationUri: '',
                            callbackUrlRequested: false,
                            error:
                                configRestored && credentialRestored
                                    ? ''
                                    : 'OpenAI Hub sign-in could not be cancelled completely; the account may remain connected'
                        });
                        return;
                    }
                    if (loginAttempts.get(this.ctx) === attempt) loginAttempts.delete(this.ctx);
                    if (existingAccount) {
                        existingAccount.config = config;
                        existingAccount.view.loggedIn = true;
                        existingAccount.view.expiresAt = credential.expires;
                        const signedIn = owner.find(config.accountLabel);
                        signedIn.view.catalogStatus = 'fallback';
                        signedIn.view.catalogError = '';
                        if (previousConfig && previousConfig.credentialKey !== config.credentialKey) {
                            cancelUsage(existingAccount);
                            if (owner === this) {
                                existingAccount.redeem = createResetRedeemer();
                                existingAccount.view.resetScope = randomUUID();
                            }
                            delete existingAccount.view.usageResetCredits;
                            delete existingAccount.view.resetResult;
                            Object.assign(existingAccount.view, initialUsage(this.usageCache, config.credentialKey), {
                                resetCards: [],
                                resetCardsStatus: 'idle'
                            });
                            this.removeCachedUsage(previousConfig.credentialKey);
                            try {
                                await this.credentials.delete(previousConfig);
                            } catch {
                                this.diagnostic('Unable to remove previous account credential after sign-in');
                            }
                        }
                    } else {
                        // Успешная запись уже могла remount-нуть Host; ответ обязан отражать сохраненный аккаунт.
                        const account = runtime(config, this.usageCache);
                        this.accounts = [...this.accounts, account];
                        account.view.loggedIn = true;
                        account.view.expiresAt = credential.expires;
                    }
                    Object.assign(this.login, {
                        status: 'done',
                        deviceCode: '',
                        verificationUri: '',
                        callbackUrlRequested: false,
                        retryAvailable: false,
                        error: ''
                    });
                    // Первый запрос принадлежит подтверждённому входу, а не промежуточной записи при замене Host.
                    void owner.refreshCatalog({ accountLabel: config.accountLabel, afterLogin: true }).catch(() => undefined);
                    await this.logging({
                        event: 'login',
                        phase: 'completed',
                        state: 'done',
                        accountLabel: config.accountLabel,
                        authMethod: config.authMethod
                    });
                    if (!this.disposed && existingAccount)
                        void this.refreshUsage({ accountLabel: config.accountLabel }).catch(() => undefined);
                });
            } catch (error) {
                if (current()) {
                    const failure =
                        (error instanceof BrowserLoginError ? error.diagnostic : undefined) ??
                        observedFailure ??
                        oauthNetworkFailure(error instanceof Error ? error : undefined, 'oauth_internal_failed');
                    Object.assign(this.login, {
                        status: 'error',
                        deviceCode: '',
                        verificationUri: '',
                        callbackUrlRequested: false,
                        retryAvailable: false,
                        error: error instanceof BrowserLoginError ? error.message : 'OpenAI Hub sign-in failed'
                    });
                    await this.logging({
                        ...failure,
                        ...(accountStage && failure.errorCode === 'oauth_internal_failed' ? { loginStage: accountStage } : {}),
                        event: 'login',
                        phase: 'failed',
                        state: 'error',
                        loginAttemptId,
                        accountLabel: request.accountLabel,
                        authMethod: request.authMethod
                    });
                    this.diagnostic(`${failure.errorCode}: ${failure.errorMessage} [${failure.networkError ?? 'other'}]`);
                }
            } finally {
                if (loginAttempts.get(this.ctx) === attempt) loginAttempts.delete(this.ctx);
                attempt.committing?.resolve();
                notifyReady?.();
            }
        })();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                ready,
                operation,
                new Promise<void>(resolve => {
                    timer = setTimeout(resolve, 30000);
                })
            ]);
        } finally {
            if (timer) clearTimeout(timer);
        }
        return this.snapshot();
    }
    async cancelLogin(): Promise<OpenAICodexSnapshot> {
        const attempt = loginAttempts.get(this.ctx);
        if (attempt) {
            attempt.cancelled = true;
            attempt.controller.abort();
            this.loginGeneration++;
            this.loginController?.abort();
            delete this.loginController;
            this.submitManualCode = undefined;
            this.retryOAuthTokenExchange = undefined;
            Object.assign(this.login, {
                status: 'idle',
                deviceCode: '',
                verificationUri: '',
                callbackUrlRequested: false,
                retryAvailable: false,
                error: ''
            });
        }
        return this.snapshot();
    }
    async retryLogin(): Promise<OpenAICodexSnapshot> {
        const retry = this.retryOAuthTokenExchange;
        if (!retry || !this.login.retryAvailable || this.disposed) throw new Error('OpenAI Hub sign-in retry is unavailable');
        retry();
        return this.snapshot();
    }
    async submitCallbackUrl(input: SubmitCallbackUrlRequest): Promise<OpenAICodexSnapshot> {
        const reject = async (callbackError: NonNullable<OpenAIHubLogEvent['callbackError']>): Promise<never> => {
            // Только фиксированная причина: URL, code и state не должны попадать в журнал.
            await this.logging({
                event: 'login',
                phase: 'failed',
                operation: 'submitCallbackUrl',
                errorCode: 'validation_failed',
                callbackError
            });
            throw new Error('OpenAI callback URL could not be accepted');
        };
        const parsed = SubmitCallbackUrlRequestSchema.safeParse(input);
        if (!parsed.success) return reject('invalid_url');
        const callback = parseCallbackUrl(parsed.data.url);
        if ('issue' in callback) return reject(callback.issue);
        if (!this.login.callbackUrlRequested || !this.submitManualCode || this.disposed) return reject('inactive_prompt');
        const attempt = loginAttempts.get(this.ctx);
        if (attempt)
            void this.logging({
                event: 'login',
                phase: 'callback_received',
                accountLabel: attempt.accountLabel,
                authMethod: attempt.authMethod
            });
        this.submitManualCode(callback.url);
        return this.snapshot();
    }
    async updateAccount(input: UpdateAccountRequest): Promise<OpenAICodexSnapshot> {
        const request = UpdateAccountRequestSchema.parse(input);
        const errors = await this.serialized(async () => {
            const account = this.find(request.accountLabel);
            const next = { ...account.config, accountLabel: request.newLabel, autoRefreshLimits: request.autoRefreshLimits };
            if (request.displayName) next.displayName = request.displayName;
            else if (request.displayName === '') delete next.displayName;
            const issues = accountErrors(
                next,
                this.accounts.map(other => other.config),
                request.accountLabel
            );
            if (issues) return issues;
            const owner = await this.persist(this.accounts.map(other => (other === account ? next : other.config)));
            account.config = next;
            const flight = owner.activeAccount(request.accountLabel)?.usageFlight;
            if (request.newLabel !== request.accountLabel) {
                cancelUsage(account);
                // Ответ для старого ID нельзя ни записать, ни выдать за обновление нового ID.
                account.catalogFlight = undefined;
                if (owner === this) this.refreshMissingCatalogs();
            } else if (!next.autoRefreshLimits && flight) {
                for (const [release, automatic] of flight.consumers) {
                    if (automatic) release();
                }
            }
            return undefined;
        });
        const snapshot = await this.snapshot();
        return errors ? { ...snapshot, accountErrors: errors } : snapshot;
    }
    async saveModels(input: SaveModelsRequest): Promise<OpenAICodexSnapshot> {
        const request = SaveModelsRequestSchema.parse(input);
        const conflicts = await this.serialized(async () => {
            const account = this.find(request.accountLabel);
            const ids = new Set(account.catalog.map(model => model.id));
            const unique = new Set(request.models.map(model => model.id));
            if (
                request.models.length !== ids.size ||
                unique.size !== ids.size ||
                request.models.some(model => !ids.has(model.id)) ||
                (ids.size && !request.models.some(model => model.enabled))
            )
                throw new Error('Invalid OpenAI Hub model settings');
            const duplicates = duplicateModelIds(request.models);
            if (duplicates.size) return [...duplicates];
            const next = { ...account.config, models: request.models.map(model => ({ ...model, name: modelName(model) })) };
            await this.persist(this.accounts.map(other => (other === account ? next : other.config)));
            account.config = next;
            return undefined;
        });
        const snapshot = await this.snapshot();
        return conflicts ? { ...snapshot, duplicateModelIds: conflicts } : snapshot;
    }
    async deleteAccount(input: AccountRequest): Promise<OpenAICodexSnapshot> {
        const request = AccountRequestSchema.parse(input);
        await this.serialized(async () => {
            const account = this.find(request.accountLabel);
            let credential: OAuthCredential | undefined;
            const attempt = loginAttempts.get(this.ctx);
            if (attempt) {
                attempt.cancelled = true;
                attempt.controller.abort();
            }
            this.loginGeneration++;
            this.loginController?.abort();
            try {
                credential = await this.credentials.take(account.config, () => {
                    account.active = false;
                    interruptAccountRequests(account);
                });
                await this.persist(this.accounts.filter(other => other !== account).map(other => other.config));
                this.accounts = this.accounts.filter(other => other !== account);
                this.removeCachedUsage(account.config.credentialKey);
                Object.assign(this.login, { status: 'idle', deviceCode: '', verificationUri: '', callbackUrlRequested: false, error: '' });
            } catch {
                account.active = true;
                if (credential) await this.credentials.restoreIfMissing(account.config, credential);
                throw new Error('OpenAI Hub account deletion failed; retry');
            }
        });
        return this.snapshot();
    }
    // Пока результат ждал в очереди, запись соседнего аккаунта могла заменить Host.
    // Переходим к его очереди только после завершения предыдущей транзакции.
    private serializeCatalog<T>(operation: (owner: AccountsRuntime) => Promise<T>): Promise<T> {
        return this.serialized(() => (this.replacement ? this.replacement.serializeCatalog(operation) : operation(this)));
    }
    async refreshCatalog(input: CatalogRequest): Promise<OpenAICodexSnapshot> {
        const { accountLabel, afterLogin } = CatalogRequestSchema.parse(input);
        const account = this.find(accountLabel);
        const scope = account.view.resetScope;
        if (!account.catalogFlight) {
            // Первый запрос мог завершиться между получением снимка входа и подключением клиента.
            if (afterLogin && account.view.catalogStatus !== 'fallback') return this.snapshot();
            void this.logging({ event: 'catalog_refresh', phase: 'started', accountLabel });
            const flight: Promise<string | undefined> = Promise.resolve().then(async () => {
                const current = () => {
                    const active = this.latest.activeAccount(accountLabel);
                    return active?.catalogFlight === flight ? active : undefined;
                };
                let errorCode: CatalogFailure = 'catalog_failed';
                try {
                    const credential = await this.credentials.valid(account.config, () => Boolean(this.latest.remounting || current()));
                    const remoteCatalog = await requestCatalog(credential, hubFetch, diagnostic => {
                        void this.logging({
                            event: 'catalog_refresh',
                            phase: 'response_received',
                            operation: 'refreshCatalog',
                            endpoint: diagnostic.endpoint,
                            httpStatus: diagnostic.httpStatus,
                            responseShape: diagnostic.responseShape,
                            count: diagnostic.count,
                            requestJson: diagnostic.requestJson,
                            responseJson: diagnostic.responseJson
                        });
                    });
                    const catalog = mergeCatalog(remoteCatalog);
                    errorCode = 'storage_failed';
                    const saved = await this.serializeCatalog(async owner => {
                        const active = current();
                        if (!active) return false;
                        const next = {
                            ...active.config,
                            models: reconcileModels(
                                active.config.models,
                                catalog.map(model => model.id)
                            ),
                            catalogLoaded: true,
                            catalogMetadata: catalog.map(model => ({
                                id: model.id,
                                contextWindow: model.contextWindow,
                                maxTokens: model.maxTokens
                            }))
                        };
                        await owner.persist(owner.accounts.map(other => (other === active ? next : other.config)));
                        const committed = current();
                        if (!committed) return false;
                        committed.config = next;
                        committed.catalog = catalog;
                        committed.view.catalogStatus = 'ready';
                        committed.view.catalogError = '';
                        return true;
                    });
                    if (!saved) return catalogDiagnostic('catalog_failed', account.config.catalogLoaded);
                    await this.logging({ event: 'catalog_refresh', phase: 'completed', accountLabel });
                    return undefined;
                } catch {
                    const failure = catalogDiagnostic(errorCode, account.config.catalogLoaded);
                    // Откат мог заменить Host дважды. Ошибка относится только к владельцу этого запроса.
                    if (this.latest.remounting) await this.latest.remounting;
                    const target = current();
                    if (target) {
                        target.view.catalogStatus = 'error';
                        target.view.catalogError = failure;
                    }
                    await this.logging({ event: 'catalog_refresh', phase: 'failed', errorCode, accountLabel });
                    return failure;
                } finally {
                    const target = current();
                    if (target) target.catalogFlight = undefined;
                }
            });
            account.catalogFlight = flight;
        }
        const failure = await account.catalogFlight;
        const snapshot = await this.snapshot();
        if (!failure) return snapshot;
        // Все ожидающие получают результат именно этого запроса, даже если новый экземпляр уже начал повтор.
        return {
            ...snapshot,
            accounts: snapshot.accounts.map(item =>
                item.accountLabel === accountLabel && item.resetScope === scope
                    ? { ...item, catalogStatus: 'error', catalogError: failure }
                    : item
            )
        };
    }
    async refreshUsage(input: UsageRequest, signal?: AbortSignal): Promise<OpenAICodexSnapshot> {
        if (signal?.aborted) return this.currentSnapshot();
        const { accountLabel, automatic } = UsageRequestSchema.parse(input);
        // Gateway передает сигнал отмены и для ручного запроса. Настройка ограничивает только фоновый опрос.
        const initial = automatic ? this.activeAccount(accountLabel) : this.find(accountLabel);
        if (!initial || (automatic && !initial.config.autoRefreshLimits)) {
            // При откате удаленной записи исходный экземпляр возвращает авторизацию уже после выхода из редактора.
            await this.pendingMutation;
            return this.serialized(() => this.snapshot());
        }
        if (!initial.usageFlight) {
            void this.logging({ event: 'usage_refresh', phase: 'started', accountLabel });
            const key = initial.config.credentialKey;
            const flight: UsageFlight = { owner: this, account: initial, controller: new AbortController(), consumers: new Map() };
            initial.usageFlight = flight;
            const fetchUsage: typeof fetch = (url, init) =>
                hubFetch(url, {
                    ...init,
                    signal: init?.signal ? AbortSignal.any([flight.controller.signal, init.signal]) : flight.controller.signal
                });
            // Уже начатая ротация должна сохранить токен даже в промежутке между экземплярами.
            const sameAccount = () =>
                (flight.owner.remounting || flight.owner.current(flight.account, accountLabel)) &&
                flight.account.config.credentialKey === key;
            const current = () => sameAccount() && flight.account.usageFlight === flight;
            void Promise.resolve().then(async () => {
                try {
                    const credential = await flight.owner.credentials.valid(flight.account.config, sameAccount, flight.controller.signal);
                    if (flight.owner.remounting) await flight.owner.remounting;
                    if (!current()) return;
                    const [usage, cards] = await Promise.allSettled([
                        requestCodexUsage(credential, fetchUsage, Date.now(), diagnostic => {
                            if (!current()) return;
                            void this.logging({
                                event: 'usage_refresh',
                                phase: 'completed',
                                operation: 'refreshUsage',
                                accountLabel,
                                requestJson: diagnostic.requestJson,
                                responseJson: diagnostic.responseJson
                            });
                        }),
                        requestResetCredits(credential, fetchUsage)
                    ]);
                    // Ответ мог прийти между выгрузкой старого экземпляра и регистрацией нового.
                    if (flight.owner.remounting) await flight.owner.remounting;
                    if (!current()) return;
                    const { account } = flight;
                    const summary = usage.status === 'fulfilled' ? usage.value : undefined;
                    const details = cards.status === 'fulfilled' ? cards.value : undefined;
                    const count = details?.availableCount ?? summary?.resetCredits;
                    account.view.resetCards = details?.cards ?? [];
                    account.view.resetCardsStatus = details ? 'ready' : 'error';
                    if (count !== undefined) account.view.usageResetCredits = count;
                    if (summary?.limits.length) {
                        account.view.usageLimited = summary.limited;
                        account.view.usageLimits = summary.limits;
                    }
                    if (summary?.credits) {
                        account.view.usageCredits = summary.credits.balance;
                        account.view.usageCreditsUnlimited = summary.credits.unlimited;
                    }
                    // Счетчик карт не меняет время последней загрузки лимитов и баланса.
                    const usageUpdated = Boolean(summary?.limits.length || summary?.credits);
                    if (usageUpdated) account.view.usageUpdatedAt = Date.now();
                    if (usageUpdated || count !== undefined) {
                        try {
                            this.usageCache.write(key, account.view);
                        } catch {
                            this.diagnostic('Unable to save cached usage');
                        }
                    }
                    if (usage.status === 'rejected') {
                        throw usage.reason instanceof UsageRequestError ? usage.reason : new UsageRequestError('Usage request failed');
                    }
                    if (!summary?.credits) throw new UsageRequestError('Usage response has missing or incomplete credit data');
                    account.view.usageStatus = 'ready';
                    account.view.usageError = '';
                    await this.logging({ event: 'usage_refresh', phase: 'completed', accountLabel });
                } catch (error) {
                    if (current()) {
                        flight.account.view.usageStatus = 'error';
                        flight.account.view.usageError = error instanceof UsageRequestError ? error.message : 'Usage authentication failed';
                        await this.logging({ event: 'usage_refresh', phase: 'failed', errorCode: 'usage_failed', accountLabel });
                        this.diagnostic('Usage refresh failed');
                    }
                } finally {
                    if (flight.account.usageFlight === flight) flight.account.usageFlight = undefined;
                    for (const release of flight.consumers.keys()) release();
                }
            });
        }
        const flight = initial.usageFlight;
        await new Promise<void>(resolve => {
            const release = () => {
                signal?.removeEventListener('abort', release);
                flight.consumers.delete(release);
                if (!flight.consumers.size && flight.account.usageFlight === flight) cancelUsage(flight.account);
                resolve();
            };
            flight.consumers.set(release, Boolean(automatic));
            signal?.addEventListener('abort', release, { once: true });
        });
        // Откат удаления возвращает учетные данные. Не выдаем временное отсутствие за окончательное удаление.
        if (automatic && !signal?.aborted) return flight.owner.serialized(() => flight.owner.snapshot());
        return signal?.aborted || flight.controller.signal.aborted ? flight.owner.currentSnapshot() : flight.owner.snapshot();
    }
    async consumeReset(input: ResetRequest): Promise<OpenAICodexSnapshot> {
        const request = ResetRequestSchema.parse(input);
        const account = this.find(request.accountLabel);
        // Под той же меткой уже могла войти другая учётная запись с таким же ID карты.
        if (!request.resetScope || request.resetScope !== account.view.resetScope)
            return { ...(await this.snapshot()), resetOutcome: 'account_changed' };
        const key = account.config.credentialKey;
        const redeem = account.redeem;
        const current = () => {
            const active = this.latest.activeAccount(request.accountLabel);
            return active?.redeem === redeem && active.config.credentialKey === key ? active : undefined;
        };
        const credential = await this.credentials.valid(account.config, () => Boolean(this.latest.remounting || current()));
        const result = await redeem(
            credential,
            { creditId: request.creditId, idempotencyKey: request.idempotencyKey, confirmed: true },
            hubFetch,
            async () => {
                // Проверка карты могла завершиться между выгрузкой Host и регистрацией его замены.
                if (this.latest.remounting) await this.latest.remounting;
                return Boolean(current());
            }
        );
        if (this.latest.remounting) await this.latest.remounting;
        const active = current();
        // При смене записи итог относится к запросу, а не к аккаунту, занявшему прежнюю метку.
        if (!active || result === 'account_changed') return { ...(await this.snapshot()), resetOutcome: result };
        active.view.resetResult = result;
        // Запрос, начатый до сброса, может вернуть уже использованную карту.
        if (result === 'reset') cancelUsage(active);
        const snapshot = await this.latest.refreshUsage({ accountLabel: request.accountLabel });
        return current() ? snapshot : { ...snapshot, resetOutcome: result };
    }
}
