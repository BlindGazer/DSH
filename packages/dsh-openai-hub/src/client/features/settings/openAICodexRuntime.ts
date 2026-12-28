import {
    type DshActiveLocale,
    type DshLocalizedClientContext,
    type DshSlotRegistrationOptions,
    type DshTranslate,
    withDshTheme
} from '@kalex/dsh-core';
import { createClientLogger } from '@kalex/dsh-logger-core';
import type { ReactElement } from 'react';
import { createElement, useSyncExternalStore } from 'react';
import { accountName } from '../../../shared/accountIdentity.ts';
import type { AuthMethod, ModelChoice } from '../../../shared/accounts.ts';
import { parseCallbackUrl } from '../../../shared/callbackUrl.ts';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { DuplicateAccountLoginError } from '../../../shared/constants/oauth-errors.ts';
import type {
    AccountSnapshot,
    OpenAICodexSnapshot,
    OpenAIHubRemote,
    TYPERT_REMOTE,
    UiComponentId,
    UiRenderError
} from '../../../shared/remote.ts';
import { CodexRenderErrorBoundary } from './CodexRenderErrorBoundary.tsx';
import type { ModelDirectories } from './modelSelectionSource.ts';
import { notifyHub } from './notifyHub.ts';
import { PendingResets } from './pendingResets.ts';
import type { OpenAIHubWireRemote } from './remoteBoundary.ts';

export type OpenAICodexRemote = OpenAIHubRemote;
interface RemoteMountService {
    $mount(contribution: typeof TYPERT_REMOTE): Promise<() => Promise<void> | void>;
}
export interface OpenAICodexClientContext extends DshLocalizedClientContext {
    readonly remote: RemoteMountService;
    readonly modelDirectories: ModelDirectories;
    get(name: string): OpenAIHubWireRemote | undefined;
    effect(callback: () => undefined | (() => void), label?: string): void;
}
type CatalogFailure = 'catalogRequestFailed' | 'catalogResponseFailed';
interface CatalogFlight {
    readonly request: Promise<OpenAICodexSnapshot>;
    notify: boolean;
}
export interface CodexClientState {
    readonly status: 'loading' | 'ready' | 'error';
    readonly snapshot?: OpenAICodexSnapshot;
    readonly error?: string;
}

function withUsage(account: AccountSnapshot, updated: AccountSnapshot): AccountSnapshot {
    return {
        ...account,
        usageStatus: updated.usageStatus,
        usageError: updated.usageError,
        usageUpdatedAt: updated.usageUpdatedAt,
        usageLimits: updated.usageLimits,
        usageLimited: updated.usageLimited,
        usageCredits: updated.usageCredits,
        usageCreditsUnlimited: updated.usageCreditsUnlimited,
        usageResetCredits: updated.usageResetCredits,
        resetCards: updated.resetCards,
        resetCardsStatus: updated.resetCardsStatus
    };
}

// Время лимитов не определяет свежесть настроек. При противоречии нужен новый снимок.
function mergePolls(snapshot: OpenAICodexSnapshot, initial?: OpenAICodexSnapshot, current?: OpenAICodexSnapshot) {
    if (!initial || !current || current === initial) return snapshot;
    const accounts: AccountSnapshot[] = [];
    for (const account of snapshot.accounts) {
        const before = initial.accounts.find(item => item.accountLabel === account.accountLabel);
        const latest = current.accounts.find(item => item.accountLabel === account.accountLabel);
        if (
            !before ||
            before === latest ||
            !account.loggedIn ||
            before.authMethod !== account.authMethod ||
            before.expiresAt !== account.expiresAt
        ) {
            accounts.push(account);
            continue;
        }
        if (!latest?.loggedIn || (account.autoRefreshLimits && !latest.autoRefreshLimits)) return undefined;
        accounts.push(latest.usageUpdatedAt < account.usageUpdatedAt ? account : withUsage(account, latest));
    }
    return { ...snapshot, accounts };
}

export class OpenAICodexController {
    private state: CodexClientState = { status: 'loading' };
    private readonly listeners = new Set<() => void>();
    private generation = 0;
    private appliedGeneration = 0;
    private inFlight: Promise<void> | undefined;
    private snapshotStarted = false;
    private reconcileAfterFlight = false;
    private pendingLogin: string | undefined;
    private loginAttempt = 0;
    private readonly catalogFlights = new Map<string, CatalogFlight>();
    constructor(
        private readonly remote: OpenAIHubRemote,
        readonly pendingResets = new PendingResets(),
        readonly parseCallback = parseCallbackUrl
    ) {}
    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };
    getSnapshot = (): CodexClientState => this.state;
    private publish(state: CodexClientState): void {
        this.state = state;
        for (const listener of this.listeners) listener();
    }
    private readonly logger = createClientLogger();
    private log(input: { event: string; operation?: string; phase?: string; durationMs?: number; errorCode?: string }): void {
        this.logger.info(input.event, {
            event: input.event,
            ...(input.operation ? { operation: input.operation } : {}),
            ...(input.phase ? { phase: input.phase } : {}),
            ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
            ...(input.errorCode ? { errorCode: input.errorCode } : {})
        });
    }
    // Запрос, отправленный до перехода, не подтверждает настройки нового чата.
    get pendingSnapshot(): Promise<void> | undefined {
        return this.snapshotStarted ? this.inFlight : undefined;
    }
    // Успешная запись также возвращает полный снимок, а опрос лимитов его не заменяет.
    get snapshotRevision(): number {
        return this.appliedGeneration;
    }
    async load(background = false): Promise<void> {
        if (this.inFlight) return this.inFlight;
        const generation = ++this.generation;
        if (!background && !this.state.snapshot) this.publish({ status: 'loading' });
        this.inFlight = (async () => {
            try {
                // Окно и чаты, открытые вместе, присоединяются до отправки общего запроса.
                await Promise.resolve();
                this.snapshotStarted = true;
                for (let attempt = 0; attempt < 2; attempt++) {
                    const initial = this.state.snapshot;
                    const result = await this.remote.snapshot();
                    if (generation !== this.generation || this.reconcileAfterFlight) return;
                    const snapshot = mergePolls(result, initial, this.state.snapshot);
                    if (!snapshot) continue;
                    this.appliedGeneration = generation;
                    this.publish({ status: 'ready', snapshot });
                    await this.afterLogin(snapshot);
                    return;
                }
            } catch {
                this.log({ event: 'snapshot', phase: 'failed', operation: 'snapshot', errorCode: 'request_failed' });
                if (generation === this.generation)
                    this.publish({
                        status: 'error',
                        error: 'OpenAI Hub request failed',
                        ...(this.state.snapshot ? { snapshot: this.state.snapshot } : {})
                    });
            } finally {
                this.snapshotStarted = false;
                this.inFlight = undefined;
                if (this.reconcileAfterFlight) {
                    this.reconcileAfterFlight = false;
                    this.reconcile();
                }
            }
        })();
        return this.inFlight;
    }
    private reconcile(): void {
        if (this.inFlight) this.reconcileAfterFlight = true;
        else void this.load(true);
    }
    private async act(
        details: { event: string; operation?: string; accountLabel?: string; authMethod?: AuthMethod; failureTitle?: OpenAICodexText },
        action: () => Promise<OpenAICodexSnapshot>,
        beforePublish?: (snapshot: OpenAICodexSnapshot) => void
    ): Promise<OpenAICodexSnapshot> {
        const generation = ++this.generation;
        const startedAt = Date.now();
        this.log({ ...details, phase: 'started' });
        try {
            const snapshot = await action();
            beforePublish?.(snapshot);
            if (generation === this.generation) {
                this.appliedGeneration = generation;
                this.publish({ status: 'ready', snapshot });
                if (details.event !== 'login') void this.afterLogin(snapshot);
            } else this.reconcile();
            this.log({ ...details, phase: 'completed', durationMs: Date.now() - startedAt });
            return snapshot;
        } catch {
            this.log({
                ...details,
                phase: 'failed',
                durationMs: Date.now() - startedAt,
                errorCode: details.event === 'login' ? 'oauth_failed' : 'request_failed'
            });
            // Только сбой записи. Ошибки полей приходят в снимке, а загрузки имеют свои правила.
            if (details.failureTitle) {
                const saved = this.state.snapshot?.accounts.find(item => item.accountLabel === details.accountLabel);
                notifyHub(
                    'error',
                    details.failureTitle,
                    details.event === 'reset' ? 'resetError' : 'actionFailed',
                    saved && accountName(saved)
                );
            }
            this.reconcile();
            throw new Error('OpenAI Hub request failed');
        }
    }
    async startLogin(
        accountLabel: string,
        authMethod: AuthMethod,
        reauthenticate = false,
        displayName?: string
    ): Promise<OpenAICodexSnapshot> {
        const attempt = ++this.loginAttempt;
        this.pendingLogin = undefined;
        const snapshot = await this.act({ event: 'login', operation: 'startLogin', accountLabel, authMethod }, () =>
            this.remote.startLogin({
                accountLabel,
                authMethod,
                ...(reauthenticate ? { reauthenticate: true } : displayName ? { displayName } : {})
            })
        );
        if (attempt !== this.loginAttempt) return snapshot;
        this.pendingLogin = accountLabel;
        return this.afterLogin(snapshot);
    }
    private async afterLogin(snapshot: OpenAICodexSnapshot): Promise<OpenAICodexSnapshot> {
        const accountLabel = this.pendingLogin;
        if (!accountLabel || snapshot.status === 'starting' || snapshot.status === 'waiting' || snapshot.retryAvailable) return snapshot;
        this.pendingLogin = undefined;
        if (snapshot.status === 'error' && snapshot.error === DuplicateAccountLoginError && !snapshot.loginErrors)
            notifyHub('error', 'loginFailed', 'accountAlreadyConnected');
        if (snapshot.status !== 'done' || snapshot.loginErrors) return snapshot;
        const account = snapshot.accounts.find(candidate => candidate.accountLabel === accountLabel);
        if (!account?.loggedIn) return snapshot;
        // Хост мог закончить загрузку до первого опроса. Ее сбой не отменяет успешный вход.
        if (account.catalogStatus === 'fallback') {
            const refreshed = await this.refreshCatalog(accountLabel, 'login').catch(() => snapshot);
            if (refreshed.accounts.some(item => item.accountLabel === accountLabel && item.catalogStatus === 'ready'))
                notifyHub('success', 'connected', 'loginComplete', accountName(account));
            return refreshed;
        }
        if (account.catalogStatus === 'error') this.catalogFailure(accountLabel, 'catalogResponseFailed');
        else notifyHub('success', 'connected', 'loginComplete', accountName(account));
        return snapshot;
    }
    cancelLogin(): Promise<OpenAICodexSnapshot> {
        this.loginAttempt++;
        this.pendingLogin = undefined;
        return this.act({ event: 'login', operation: 'cancelLogin' }, () => this.remote.cancelLogin());
    }
    async retryLogin(): Promise<OpenAICodexSnapshot> {
        return this.afterLogin(await this.act({ event: 'login', operation: 'retryLogin' }, () => this.remote.retryLogin()));
    }
    async submitCallbackUrl(url: string): Promise<OpenAICodexSnapshot> {
        return this.afterLogin(
            await this.act({ event: 'login', operation: 'submitCallbackUrl' }, () => this.remote.submitCallbackUrl({ url }))
        );
    }
    updateAccount(
        accountLabel: string,
        newLabel: string,
        autoRefreshLimits: boolean,
        beforePublish?: (snapshot: OpenAICodexSnapshot) => void,
        displayName?: string
    ): Promise<OpenAICodexSnapshot> {
        const previous = this.state.snapshot?.accounts.find(account => account.accountLabel === accountLabel);
        return this.act(
            {
                event: 'account_update',
                operation: 'updateAccount',
                accountLabel,
                failureTitle: displayName === undefined ? 'autoRefreshLimits' : 'renameTitle'
            },
            async () => {
                const snapshot = await this.remote.updateAccount({
                    accountLabel,
                    newLabel,
                    autoRefreshLimits,
                    ...(displayName !== undefined ? { displayName } : {})
                });
                if (snapshot.accountErrors || !previous || previous.autoRefreshLimits === autoRefreshLimits) return snapshot;
                return {
                    ...snapshot,
                    accounts: snapshot.accounts.map(account =>
                        account.accountLabel === newLabel && account.usageUpdatedAt <= previous.usageUpdatedAt
                            ? {
                                  ...account,
                                  usageStatus: previous.usageStatus,
                                  usageLimited: previous.usageLimited,
                                  usageLimits: previous.usageLimits,
                                  usageCredits: previous.usageCredits,
                                  usageCreditsUnlimited: previous.usageCreditsUnlimited,
                                  usageResetCredits: account.usageResetCredits ?? previous.usageResetCredits,
                                  usageUpdatedAt: previous.usageUpdatedAt,
                                  usageError: previous.usageError
                              }
                            : account
                    )
                };
            },
            beforePublish
        );
    }
    async deleteAccount(accountLabel: string): Promise<OpenAICodexSnapshot> {
        const snapshot = await this.act(
            { event: 'account_delete', operation: 'deleteAccount', accountLabel, failureTitle: 'deleteAccount' },
            () => this.remote.deleteAccount({ accountLabel })
        );
        if (!snapshot.accounts.some(item => item.accountLabel === accountLabel)) {
            this.pendingResets.clear(accountLabel, !snapshot.accounts.length);
            notifyHub('success', 'deleteAccount', 'accountDeleted');
        }
        return snapshot;
    }
    refreshCatalog(accountLabel: string, source: 'background' | 'login' | 'manual' = 'background'): Promise<OpenAICodexSnapshot> {
        const notify = source !== 'background';
        const current = this.catalogFlights.get(accountLabel);
        if (current) {
            current.notify ||= notify;
            return current.request;
        }
        const request = this.act({ event: 'catalog_refresh', operation: 'refreshCatalog', accountLabel }, () =>
            this.remote.refreshCatalog(source === 'login' ? { accountLabel, afterLogin: true } : { accountLabel })
        ).then(
            snapshot => {
                const account = snapshot.accounts.find(candidate => candidate.accountLabel === accountLabel);
                this.finishCatalog(accountLabel, account?.catalogStatus === 'error' ? 'catalogResponseFailed' : undefined);
                return snapshot;
            },
            error => {
                this.finishCatalog(accountLabel, 'catalogRequestFailed');
                throw error;
            }
        );
        this.catalogFlights.set(accountLabel, { request, notify });
        return request;
    }
    private finishCatalog(accountLabel: string, reason?: CatalogFailure): void {
        const flight = this.catalogFlights.get(accountLabel);
        this.catalogFlights.delete(accountLabel);
        if (reason && flight?.notify) this.catalogFailure(accountLabel, reason);
    }
    private catalogFailure(accountLabel: string, reason: CatalogFailure): void {
        const account = this.state.snapshot?.accounts.find(item => item.accountLabel === accountLabel);
        if (account) notifyHub('error', 'catalogError', reason, accountName(account));
    }
    async pollUsage(accountLabel: string, signal: AbortSignal): Promise<void> {
        // Фоновый ответ одной записи не должен отменять действия пользователя и обновления других записей.
        const initial = this.state.snapshot?.accounts.find(item => item.accountLabel === accountLabel);
        try {
            const result = await this.remote.refreshUsage({ accountLabel, automatic: true }, signal);
            const snapshot = this.state.snapshot;
            if (signal.aborted || !snapshot || !initial) return;
            const current = snapshot.accounts.find(item => item.accountLabel === accountLabel);
            if (!current?.autoRefreshLimits || !current.loggedIn || current.authMethod !== initial.authMethod) return;
            const updated = result.accounts.find(item => item.accountLabel === accountLabel);
            // Новый снимок мог уже вернуть запись с прежней меткой или продленным сроком авторизации.
            if (current !== initial && (!updated?.loggedIn || !updated.autoRefreshLimits)) return;
            if (current.expiresAt !== initial.expiresAt && current.expiresAt !== updated?.expiresAt) return;
            if (current.usageUpdatedAt !== initial.usageUpdatedAt || current.usageResetCredits !== initial.usageResetCredits) return;
            const accounts = snapshot.accounts.flatMap(item => {
                if (item !== current) return item;
                if (!updated) return [];
                const account = {
                    ...item,
                    loggedIn: updated.loggedIn,
                    expiresAt: updated.expiresAt,
                    autoRefreshLimits: updated.autoRefreshLimits
                };
                if (item.usageUpdatedAt > updated.usageUpdatedAt) return account;
                return withUsage(account, updated);
            });
            this.publish({ ...this.state, snapshot: { ...snapshot, accounts } });
        } catch {
            if (!signal.aborted)
                this.log({ event: 'usage_refresh', operation: 'refreshUsage', phase: 'failed', errorCode: 'request_failed' });
        }
    }
    refreshUsage(accountLabel: string): Promise<OpenAICodexSnapshot> {
        return this.act({ event: 'usage_refresh', operation: 'refreshUsage', accountLabel }, () =>
            this.remote.refreshUsage({ accountLabel })
        );
    }
    saveModels(accountLabel: string, models: readonly ModelChoice[]): Promise<OpenAICodexSnapshot> {
        return this.act({ event: 'models_save', operation: 'saveModels', accountLabel, failureTitle: 'models' }, () =>
            this.remote.saveModels({ accountLabel, models: models.map(model => ({ ...model })) })
        );
    }
    consumeReset(input: Parameters<OpenAIHubRemote['consumeReset']>[0]): Promise<OpenAICodexSnapshot> {
        return this.act({ event: 'reset', operation: 'consumeReset', accountLabel: input.accountLabel, failureTitle: 'resetResult' }, () =>
            this.remote.consumeReset(input)
        );
    }
}
export function useCodexState(controller: OpenAICodexController): CodexClientState {
    return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
}

export function registerCodexSlot<TProps extends object>(
    context: OpenAICodexClientContext,
    options: DshSlotRegistrationOptions & { readonly locale: string },
    component: (props: TProps & { locale: DshActiveLocale; text: DshTranslate }) => ReactElement | null | undefined,
    props: TProps,
    onError: (error: UiRenderError) => Promise<true>,
    onReady: (componentId: UiComponentId) => Promise<true>
): void {
    const componentId = options.id ?? options.name;
    context.slots.inject(options.name, () =>
        context.slots.register<{ sessionId?: string }>(
            options,
            withDshTheme(({ t, ...slotProps }) =>
                createElement(
                    CodexRenderErrorBoundary,
                    { fallbackText: t('renderFailure'), componentId, onError, onReady },
                    createElement(component, { ...slotProps, ...props, locale: context.locale.getSnapshot().active, text: t })
                )
            )
        )
    );
}
export { RemoteNamespace, ServiceKey } from '../../../shared/constants/runtime.ts';
export type { AccountSnapshot };
