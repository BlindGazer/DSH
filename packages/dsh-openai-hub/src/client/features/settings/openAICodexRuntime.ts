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
import { AccountSession } from './accountSession.ts';
import { CodexRenderErrorBoundary } from './CodexRenderErrorBoundary.tsx';
import type { ModelDirectories } from './modelSelectionSource.ts';
import { notifyCatalog, notifyHub, notifyLoginFailure } from './notifyHub.ts';
import { PendingResets } from './pendingResets.ts';
import { disposeQuotaPolling } from './quotaPolling.ts';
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
type CatalogSource = 'background' | 'login' | 'manual';
interface CatalogFlight {
    readonly request: Promise<OpenAICodexSnapshot>;
    source: CatalogSource;
    name: string;
}
interface LoginAttempt {
    readonly label: string;
    pending: boolean;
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
            before.resetScope !== account.resetScope ||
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
    readonly session = new AccountSession(this);
    private state: CodexClientState = { status: 'loading' };
    private readonly listeners = new Set<() => void>();
    private generation = 0;
    private appliedGeneration = 0;
    private lastRead = 0;
    private readonly changes = new Set<Promise<void>>();
    private inFlight: Promise<void> | undefined;
    private snapshotStarted = false;
    private reconcileAfterFlight = false;
    private loginAttempt: LoginAttempt | undefined;
    private obsoleteLogin = false;
    private disposed = false;
    private renaming: Promise<void> | undefined;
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
    dispose() {
        this.disposed = true;
        this.generation++;
        this.loginAttempt = undefined;
        this.catalogFlights.clear();
        this.listeners.clear();
        this.session.dispose();
        disposeQuotaPolling(this);
    }
    private publish(state: CodexClientState): void {
        const previous = this.state.snapshot;
        this.state = state;
        const { snapshot } = state;
        if (previous && snapshot) {
            // Пока панель закрыта, тот же ID может перейти к другому аккаунту.
            for (const label of this.catalogFlights.keys()) {
                const before = previous.accounts.find(item => item.accountLabel === label);
                const current = snapshot.accounts.find(item => item.accountLabel === label);
                if (before?.resetScope !== current?.resetScope) this.catalogFlights.delete(label);
            }
            const attempt = this.session.loginAttempt;
            this.session.reconcile(previous.accounts, snapshot.accounts);
            // На сервере ещё может идти вход для исчезнувшей записи. Не показываем его код новой.
            if (attempt !== this.session.loginAttempt && snapshot.status !== 'done') {
                this.loginAttempt = undefined;
                this.obsoleteLogin = true;
            }
            if (this.obsoleteLogin && (snapshot.status === 'starting' || snapshot.status === 'waiting' || snapshot.retryAvailable)) {
                this.state = {
                    ...state,
                    snapshot: {
                        ...snapshot,
                        status: 'idle',
                        deviceCode: '',
                        verificationUri: '',
                        retryAvailable: false,
                        callbackUrlRequested: false
                    }
                };
            } else this.obsoleteLogin = false;
        }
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
    // Снимок, захваченный записью до ухода, не подтверждает состояние при возврате.
    get pendingPanelWork() {
        const pending = this.pendingSnapshot;
        return this.changes.size ? Promise.all([...this.changes, pending]) : pending;
    }
    async checkAccounts() {
        const before = this.lastRead;
        await this.load(true);
        // Обновление квоты или моделей могло заменить чтение. Ждём уже запущенную сверку, не создавая новых запросов.
        while (this.lastRead === before && this.inFlight) await this.inFlight;
        return this.lastRead !== before && this.state.status === 'ready';
    }
    async load(background = false): Promise<void> {
        // Сверка от другой записи не должна увидеть новый ID раньше подтверждения его переноса.
        if (this.renaming) await this.renaming;
        if (this.disposed) return;
        const pending = this.inFlight;
        this.inFlight ??= this.readSnapshot(++this.generation);
        // Панель может присоединиться к чтению чата после отказа. Убираем прежнюю ошибку и при общем запросе.
        if (!background && !this.state.snapshot && (!pending || this.state.status === 'error')) this.publish({ status: 'loading' });
        return this.inFlight;
    }
    private async readSnapshot(generation: number): Promise<void> {
        try {
            // Окно и чаты, открытые вместе, присоединяются до отправки общего запроса.
            await Promise.resolve();
            if (this.disposed) return;
            this.snapshotStarted = true;
            for (let attempt = 0; attempt < 2; attempt++) {
                const initial = this.state.snapshot;
                const result = await this.remote.snapshot();
                if (generation !== this.generation || this.reconcileAfterFlight) return;
                const snapshot = mergePolls(result, initial, this.state.snapshot);
                if (!snapshot) continue;
                this.lastRead = generation;
                this.appliedGeneration = generation;
                this.publish({ status: 'ready', snapshot });
                // Опрос снимка окончен. Первый каталог Home не должен блокировать опрос входа Work.
                return this.afterLogin(snapshot).then(() => undefined);
            }
        } catch {
            if (this.disposed) return;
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
    }
    private reconcile(): void {
        if (this.session.panel.getSnapshot().check === 'pending' && this.changes.size) return;
        if (this.inFlight) this.reconcileAfterFlight = true;
        else void this.load(true);
    }
    private savedName(label: string) {
        const saved = this.state.snapshot?.accounts.find(item => item.accountLabel === label);
        return saved ? accountName(saved) : label;
    }
    private async act(
        details: { event: string; operation?: string; accountLabel?: string; authMethod?: AuthMethod; failure?: OpenAICodexText },
        action: () => Promise<OpenAICodexSnapshot>,
        beforePublish?: (snapshot: OpenAICodexSnapshot) => void
    ): Promise<OpenAICodexSnapshot> {
        if (this.disposed) throw new Error('OpenAI Hub client disposed');
        const generation = ++this.generation;
        const startedAt = Date.now();
        const name = details.failure && details.accountLabel && this.savedName(details.accountLabel);
        const change = details.event === 'catalog_refresh' || details.event === 'usage_refresh' ? undefined : Promise.withResolvers<void>();
        if (change) this.changes.add(change.promise);
        this.log({ ...details, phase: 'started' });
        try {
            const snapshot = await action();
            if (this.disposed) throw new Error('OpenAI Hub client disposed');
            beforePublish?.(snapshot);
            if (generation === this.generation) {
                this.appliedGeneration = generation;
                this.publish({ status: 'ready', snapshot });
                if (details.event !== 'login') void this.afterLogin(snapshot);
            } else this.reconcile();
            this.log({ ...details, phase: 'completed', durationMs: Date.now() - startedAt });
            return snapshot;
        } catch {
            if (this.disposed) throw new Error('OpenAI Hub client disposed');
            this.log({
                ...details,
                phase: 'failed',
                durationMs: Date.now() - startedAt,
                errorCode: details.event === 'login' ? 'oauth_failed' : 'request_failed'
            });
            // Только сбой записи. Ошибки полей приходят в снимке, а загрузки имеют свои правила.
            if (details.failure && name) notifyHub('error', details.failure, name);
            this.reconcile();
            throw new Error('OpenAI Hub request failed');
        } finally {
            if (change) {
                this.changes.delete(change.promise);
                change.resolve();
            }
        }
    }
    async startLogin(
        accountLabel: string,
        authMethod: AuthMethod,
        reauthenticate = false,
        displayName?: string
    ): Promise<OpenAICodexSnapshot> {
        const attempt = { label: accountLabel, pending: false };
        this.obsoleteLogin = false;
        this.loginAttempt = attempt;
        // Предыдущий запрос этой записи ещё относится к старой авторизации. Другие аккаунты независимы.
        this.catalogFlights.delete(accountLabel);
        const snapshot = await this.act({ event: 'login', operation: 'startLogin', accountLabel, authMethod }, () =>
            this.remote.startLogin({
                accountLabel,
                authMethod,
                ...(reauthenticate ? { reauthenticate: true } : displayName ? { displayName } : {})
            })
        );
        if (attempt !== this.loginAttempt) return snapshot;
        attempt.pending = true;
        return this.afterLogin(snapshot);
    }
    private async afterLogin(snapshot: OpenAICodexSnapshot): Promise<OpenAICodexSnapshot> {
        const attempt = this.loginAttempt;
        if (!attempt?.pending || snapshot.status === 'starting' || snapshot.status === 'waiting' || snapshot.retryAvailable)
            return snapshot;
        attempt.pending = false;
        const accountLabel = attempt.label;
        if (snapshot.status === 'error' && !snapshot.loginErrors)
            notifyLoginFailure(snapshot.error === DuplicateAccountLoginError ? 'accountAlreadyConnected' : 'loginRetry');
        if (snapshot.status !== 'done' || snapshot.loginErrors) return snapshot;
        const account = snapshot.accounts.find(candidate => candidate.accountLabel === accountLabel);
        if (!account?.loggedIn) return snapshot;
        // Хост мог закончить загрузку до первого опроса. Ее сбой не отменяет успешный вход.
        if (account.catalogStatus === 'fallback')
            return this.requestCatalog(accountLabel, 'login', accountName(account)).catch(() => snapshot);
        // Результат мог прийти с самого обновления каталога. Не публикуем его ещё раз от имени кнопки.
        this.catalogFlights.delete(accountLabel);
        notifyCatalog('login', accountName(account), account);
        return snapshot;
    }
    cancelLogin(): Promise<OpenAICodexSnapshot> {
        const label = this.loginAttempt?.label;
        if (label && this.catalogFlights.get(label)?.source === 'login') this.catalogFlights.delete(label);
        this.loginAttempt = undefined;
        return this.act({ event: 'login', operation: 'cancelLogin' }, () => this.remote.cancelLogin());
    }
    private async continueLogin(operation: 'retryLogin' | 'submitCallbackUrl', action: () => Promise<OpenAICodexSnapshot>) {
        const attempt = this.loginAttempt;
        const snapshot = await this.act({ event: 'login', operation }, action);
        return attempt === this.loginAttempt ? this.afterLogin(snapshot) : snapshot;
    }
    retryLogin(): Promise<OpenAICodexSnapshot> {
        return this.continueLogin('retryLogin', () => this.remote.retryLogin());
    }
    submitCallbackUrl(url: string): Promise<OpenAICodexSnapshot> {
        return this.continueLogin('submitCallbackUrl', () => this.remote.submitCallbackUrl({ url }));
    }
    updateAccount(
        accountLabel: string,
        newLabel: string,
        autoRefreshLimits: boolean,
        beforePublish?: (snapshot: OpenAICodexSnapshot) => void,
        displayName?: string
    ): Promise<OpenAICodexSnapshot> {
        const previous = this.state.snapshot?.accounts.find(account => account.accountLabel === accountLabel);
        const request = this.act(
            {
                event: 'account_update',
                operation: 'updateAccount',
                accountLabel,
                failure: displayName === undefined ? 'autoRefreshFailed' : 'renameFailed'
            },
            async () => {
                const snapshot = await this.remote.updateAccount({
                    accountLabel,
                    newLabel,
                    autoRefreshLimits,
                    ...(displayName !== undefined ? { displayName } : {})
                });
                if (!snapshot.accountErrors && newLabel !== accountLabel) this.catalogFlights.delete(accountLabel);
                if (snapshot.accountErrors || !previous || previous.autoRefreshLimits === autoRefreshLimits) return snapshot;
                return {
                    ...snapshot,
                    accounts: snapshot.accounts.map(account =>
                        account.accountLabel === newLabel &&
                        account.resetScope === previous.resetScope &&
                        account.usageUpdatedAt <= previous.usageUpdatedAt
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
        if (newLabel !== accountLabel) {
            const finish = () => {
                this.renaming = undefined;
            };
            this.renaming = request.then(finish, finish);
        }
        return request;
    }
    async deleteAccount(accountLabel: string): Promise<OpenAICodexSnapshot> {
        const name = this.savedName(accountLabel);
        // Host прерывает запросы и при последующем откате удаления.
        this.catalogFlights.delete(accountLabel);
        const snapshot = await this.act(
            { event: 'account_delete', operation: 'deleteAccount', accountLabel, failure: 'deleteFailed' },
            () => this.remote.deleteAccount({ accountLabel }),
            result => {
                if (result.accounts.some(item => item.accountLabel === accountLabel)) throw new Error('Account deletion not confirmed');
            }
        );
        this.pendingResets.clear(accountLabel, !snapshot.accounts.length);
        notifyHub('success', 'accountDeleted', name);
        return snapshot;
    }
    refreshCatalog(accountLabel: string, source: 'manual' | 'background' = 'background'): Promise<OpenAICodexSnapshot> {
        return this.requestCatalog(accountLabel, source, this.savedName(accountLabel));
    }
    private requestCatalog(accountLabel: string, source: CatalogSource, name: string): Promise<OpenAICodexSnapshot> {
        const current = this.catalogFlights.get(accountLabel);
        if (current) {
            // Один ответ на общий запрос. Вход включает результат каталога, ручной запрос отменяет тишину фонового.
            if (source === 'login' || (source === 'manual' && current.source === 'background')) {
                current.source = source;
                current.name = name;
            }
            return current.request;
        }
        const request: Promise<OpenAICodexSnapshot> = this.act(
            { event: 'catalog_refresh', operation: 'refreshCatalog', accountLabel },
            () => this.remote.refreshCatalog(source === 'login' ? { accountLabel, afterLogin: true } : { accountLabel })
        ).then(
            snapshot => {
                const account = snapshot.accounts.find(candidate => candidate.accountLabel === accountLabel);
                this.finishCatalog(accountLabel, request, account);
                return snapshot;
            },
            error => {
                this.finishCatalog(accountLabel, request);
                throw error;
            }
        );
        this.catalogFlights.set(accountLabel, { request, source, name });
        return request;
    }
    private finishCatalog(accountLabel: string, request: Promise<OpenAICodexSnapshot>, account?: AccountSnapshot): void {
        const flight = this.catalogFlights.get(accountLabel);
        if (flight?.request !== request) return;
        this.catalogFlights.delete(accountLabel);
        if (flight.source === 'background') return;
        notifyCatalog(flight.source, flight.name, account);
    }
    async pollUsage(accountLabel: string, signal: AbortSignal): Promise<void> {
        if (this.disposed) return;
        // Фоновый ответ одной записи не должен отменять действия пользователя и обновления других записей.
        const initial = this.state.snapshot?.accounts.find(item => item.accountLabel === accountLabel);
        try {
            const result = await this.remote.refreshUsage({ accountLabel, automatic: true }, signal);
            const snapshot = this.state.snapshot;
            if (this.disposed || signal.aborted || !snapshot || !initial || this.renaming) return;
            const current = snapshot.accounts.find(item => item.accountLabel === accountLabel);
            if (!current?.autoRefreshLimits || !current.loggedIn || current.authMethod !== initial.authMethod) return;
            const updated = result.accounts.find(item => item.accountLabel === accountLabel);
            // Метка, время обновления и срок входа могут совпасть у разных аккаунтов.
            if (initial.resetScope !== current.resetScope) return;
            if (updated && updated.resetScope !== current.resetScope) return this.reconcile();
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
        return this.act({ event: 'models_save', operation: 'saveModels', accountLabel, failure: 'modelsSaveFailed' }, () =>
            this.remote.saveModels({ accountLabel, models: models.map(model => ({ ...model })) })
        );
    }
    consumeReset(input: Parameters<OpenAIHubRemote['consumeReset']>[0]): Promise<OpenAICodexSnapshot> {
        return this.act({ event: 'reset', operation: 'consumeReset', accountLabel: input.accountLabel, failure: 'resetPending' }, () =>
            this.remote.consumeReset(input)
        );
    }
}
export function useCodexState(controller: OpenAICodexController): CodexClientState {
    return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
}

export interface CodexSlotContext {
    readonly slots: DshLocalizedClientContext['slots'];
    readonly locale: Pick<DshLocalizedClientContext['locale'], 'getSnapshot'>;
}

export function registerCodexSlot<TProps extends object>(
    context: CodexSlotContext,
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
