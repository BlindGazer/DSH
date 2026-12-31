import type { AccountErrors } from '../../../shared/accountIdentity.ts';
import type { AuthMethod } from '../../../shared/accounts.ts';
import type { AccountSnapshot, ModelChoice, ResetRequest } from '../../../shared/remote.ts';
import type { OpenAICodexController } from './openAICodexRuntime.ts';
import { PanelPolling } from './quotaPolling.ts';

interface PanelState {
    owner: string;
    check?: 'pending' | 'failed' | undefined;
    openAccountLabel: string;
    deleteConfirmLabel: string;
    accountActionPendingLabel: string;
    reauthenticateAccount?: Pick<AccountSnapshot, 'accountLabel' | 'authMethod'> | undefined;
    toggles: ReadonlySet<string>;
}

export interface Identity {
    displayName: string;
    label: string;
    checkName: boolean;
    checkLabel: boolean;
    rejected?: { name: string; label: string; errors: AccountErrors };
}

interface AccountEditor {
    identity?: Identity | undefined;
    modelEdits?: readonly ModelChoice[] | undefined;
    rejectedIds: readonly string[];
    deleteModalOpen: boolean;
    storedReset?: ResetRequest | undefined;
    confirmation?: Pick<ResetRequest, 'creditId' | 'resetScope'> | undefined;
    selectedCard: string;
    usageFailed: boolean;
    busy: boolean;
}

interface LoginEditor {
    identity?: Identity | undefined;
    addLoginOpen: boolean;
    authMethod: AuthMethod;
    error?: string | null | undefined;
    busy: boolean;
    callbackInFlight: boolean;
    loginStarted: boolean;
    loginPending: boolean;
    callbackUrl: string;
}

// Черновики принадлежат одному подключению клиента. При переходе меняется только владелец окна.
function draft<T extends object>(initial: T) {
    let value = initial;
    const listeners = new Set<() => void>();
    function publish(next: T) {
        value = next;
        for (const notify of listeners) notify();
    }
    return {
        getSnapshot: () => value,
        subscribe(notify: () => void) {
            listeners.add(notify);
            return () => listeners.delete(notify);
        },
        update: (patch: Partial<T>) => publish({ ...value, ...patch }),
        reset: () => publish(initial)
    };
}

function accountDraft() {
    return draft<AccountEditor>({ deleteModalOpen: false, busy: false, selectedCard: '', usageFailed: false, rejectedIds: [] });
}

export class AccountSession {
    readonly panel = draft<PanelState>({
        owner: '',
        openAccountLabel: '',
        deleteConfirmLabel: '',
        accountActionPendingLabel: '',
        toggles: new Set()
    });
    account = accountDraft();
    readonly login = draft<LoginEditor>({
        addLoginOpen: false,
        authMethod: 'device-code',
        busy: false,
        callbackInFlight: false,
        loginStarted: false,
        loginPending: false,
        callbackUrl: ''
    });
    private attempt = 0;
    get loginAttempt() {
        return this.attempt;
    }
    nextLoginAttempt() {
        return ++this.attempt;
    }
    private readonly panels = new Set<string>();
    private readonly listeners = new Set<() => void>();
    private disconnect: (() => void) | undefined;
    private disposed = false;
    private connected = false;
    private visit = 0;

    readonly polling: PanelPolling;
    constructor(private readonly controller: OpenAICodexController) {
        this.polling = new PanelPolling(controller);
    }

    // Сервер может удалить запись, пока обе панели закрыты. Не переносим подтверждения на новую запись с тем же ID.
    reconcile(previous: readonly AccountSnapshot[], accounts: readonly AccountSnapshot[]) {
        const { openAccountLabel, deleteConfirmLabel, reauthenticateAccount } = this.panel.getSnapshot();
        const label = openAccountLabel || deleteConfirmLabel || reauthenticateAccount?.accountLabel;
        if (!label) return;
        const current = accounts.find(item => item.accountLabel === label);
        const before = previous.find(item => item.accountLabel === label);
        if (current && (!before || before.resetScope === current.resetScope)) return;
        // Запоздалые ответы могут менять только прежний черновик.
        this.account = accountDraft();
        this.panel.update({ openAccountLabel: current && !this.panel.getSnapshot().check ? openAccountLabel : '', deleteConfirmLabel: '' });
        if (reauthenticateAccount) {
            this.nextLoginAttempt();
            this.login.reset();
            this.panel.update({ reauthenticateAccount: undefined });
        }
    }

    get writing() {
        const { toggles, accountActionPendingLabel } = this.panel.getSnapshot();
        return Boolean(toggles.size || accountActionPendingLabel || this.account.getSnapshot().busy || this.login.getSnapshot().busy);
    }

    // В момент перехода обе поверхности могут быть смонтированы одновременно.
    subscribe = (notify: () => void) => {
        if (this.disposed) return () => undefined;
        this.listeners.add(notify);
        this.disconnect ??= this.controller.subscribe(() => {
            for (const listener of this.listeners) listener();
        });
        return () => {
            this.listeners.delete(notify);
            if (!this.listeners.size) this.release();
        };
    };

    // Ответ на запрос, отправленный до возврата, не подтверждает личность записи.
    checkAccounts = async () => {
        const visit = ++this.visit;
        this.panel.update({ check: 'pending' });
        const previous = this.controller.pendingPanelWork;
        if (previous) await previous;
        if (this.disposed || visit !== this.visit) return;
        const fresh = await this.controller.checkAccounts();
        if (this.disposed || visit !== this.visit) return;
        this.panel.update({ check: fresh ? undefined : 'failed' });
    };

    attach(id: string) {
        if (this.disposed) return;
        this.panels.add(id);
        if (!this.panel.getSnapshot().owner) this.panel.update({ owner: id });
        if (!this.connected) {
            this.connected = true;
            if (this.controller.getSnapshot().snapshot) void this.checkAccounts();
            else void this.controller.load(true);
        }
        return () => {
            this.panels.delete(id);
            if (this.panel.getSnapshot().owner === id) this.panel.update({ owner: this.panels.values().next().value ?? '' });
            // При замене слота за один проход React не нужен новый запрос снимка.
            if (!this.panels.size)
                queueMicrotask(() => {
                    if (this.panels.size) return;
                    this.visit++;
                    this.connected = false;
                    this.polling.stop();
                });
        };
    }

    private release() {
        this.disconnect?.();
        this.disconnect = undefined;
    }

    dispose() {
        this.disposed = true;
        this.nextLoginAttempt();
        this.polling.stop();
        this.release();
        this.listeners.clear();
        this.panels.clear();
        this.panel.reset();
        this.account = accountDraft();
        this.login.reset();
    }
}
