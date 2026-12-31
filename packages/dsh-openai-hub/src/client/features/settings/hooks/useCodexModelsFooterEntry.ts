import { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { AccountSnapshot } from '../../../../shared/remote.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';

export function useCodexModelsFooterEntry(controller: OpenAICodexController) {
    const { session } = controller;
    const { panel } = session;
    const id = useId();
    const navigation = useSyncExternalStore(panel.subscribe, panel.getSnapshot, panel.getSnapshot);
    const state = useSyncExternalStore(session.subscribe, controller.getSnapshot, controller.getSnapshot);
    useLayoutEffect(() => session.attach(id), [session, id]);
    const active = navigation.owner === id;
    const { openAccountLabel, deleteConfirmLabel, accountActionPendingLabel, reauthenticateAccount } = navigation;
    // Пока нет первого снимка, отсутствие аккаунтов ещё не подтверждено. Фоновые ошибки не закрывают готовый список.
    const check = state.snapshot ? navigation.check : state.status === 'error' ? 'failed' : 'pending';
    const accounts: readonly AccountSnapshot[] = state.snapshot?.accounts ?? [];
    const footerRef = useRef<HTMLDivElement>(null);
    const retrying = useRef(false);
    const previous = useRef({ label: '', signingIn: false });
    // После входа кнопка может исчезнуть вместе с предупреждением или появиться в заново открытом окне.
    useLayoutEffect(() => {
        if (!active) {
            retrying.current = false;
            previous.current = { label: '', signingIn: false };
            return;
        }
        const label = openAccountLabel || deleteConfirmLabel || reauthenticateAccount?.accountLabel || '';
        const { label: lastLabel, signingIn } = previous.current;
        const root = footerRef.current;
        if (check) {
            if (check === 'failed' && document.activeElement === document.body) root?.querySelector('button')?.focus();
            if (label && !lastLabel) previous.current = { label, signingIn: Boolean(reauthenticateAccount) };
            return;
        }
        if (retrying.current && !label && document.activeElement === document.body) {
            root?.querySelector<HTMLButtonElement>('[data-settings] button, [data-row-sign-in] button, [data-add-account] button')?.focus();
        }
        retrying.current = false;
        if (signingIn && !reauthenticateAccount && openAccountLabel) {
            root?.querySelector<HTMLButtonElement>('[data-panel-sign-in] button')?.focus();
        } else if (lastLabel && openAccountLabel && lastLabel !== openAccountLabel) {
            // При восстановлении после сверки Modal ещё устанавливает начальный фокус.
            const rename = root?.querySelector<HTMLButtonElement>('[data-action="rename"] button');
            if (rename)
                queueMicrotask(() => {
                    if (rename.isConnected && rename.closest('[role="dialog"]')?.contains(document.activeElement)) rename.focus();
                });
        } else if (lastLabel && !label) {
            const account = [...(root?.querySelectorAll<HTMLElement>('[data-account]') ?? [])].find(
                item => item.dataset.account === lastLabel
            );
            if (!account) root?.querySelector<HTMLButtonElement>('[data-add-account] button')?.focus();
            else if (signingIn || document.activeElement === document.body) {
                const signIn = signingIn ? account.querySelector<HTMLButtonElement>('[data-row-sign-in] button') : null;
                (signIn ?? account.querySelector<HTMLButtonElement>('[data-settings] button'))?.focus();
            }
        }
        previous.current = { label, signingIn: Boolean(reauthenticateAccount) };
    }, [active, openAccountLabel, deleteConfirmLabel, reauthenticateAccount, check]);
    const onAccountRenamed = (previousLabel: string, newLabel: string) => {
        if (panel.getSnapshot().openAccountLabel === previousLabel) panel.update({ openAccountLabel: newLabel });
    };
    const reauthenticate = (account: AccountSnapshot) =>
        panel.update({ owner: id, reauthenticateAccount: { accountLabel: account.accountLabel, authMethod: account.authMethod } });
    const cancelDeleteAccount = () => {
        if (!panel.getSnapshot().accountActionPendingLabel) panel.update({ deleteConfirmLabel: '' });
    };
    const confirmDeleteAccount = async (accountLabel: string) => {
        const current = panel.getSnapshot();
        if (current.deleteConfirmLabel !== accountLabel || current.accountActionPendingLabel) return;
        panel.update({ accountActionPendingLabel: accountLabel });
        try {
            await controller.deleteAccount(accountLabel);
            panel.update({ deleteConfirmLabel: '' });
        } catch {
            // Контроллер уже сообщил об отказе. Оставляем окно открытым для повтора.
        } finally {
            panel.update({ accountActionPendingLabel: '' });
        }
    };
    return {
        state,
        check,
        retry: () => {
            if (state.snapshot) return session.checkAccounts();
            retrying.current = true;
            return controller.load();
        },
        footerRef,
        accounts,
        toggles: navigation.toggles,
        active,
        activate: () => panel.update({ owner: id }),
        openAccountLabel: active ? openAccountLabel : '',
        openAccount: (account: AccountSnapshot) => {
            if (session.account.getSnapshot().busy || panel.getSnapshot().openAccountLabel) return;
            session.account.reset();
            session.account.update({ storedReset: controller.pendingResets.restore(account) });
            panel.update({ owner: id, openAccountLabel: account.accountLabel });
        },
        closeAccount: () => {
            panel.update({ openAccountLabel: '' });
            session.account.reset();
        },
        onAccountRenamed,
        accountActionPendingLabel,
        deleteConfirmLabel: active ? deleteConfirmLabel : '',
        reauthenticateAccount: active ? reauthenticateAccount : undefined,
        reauthenticate,
        requestDeleteAccount: (label: string) => panel.update({ owner: id, deleteConfirmLabel: label }),
        cancelDeleteAccount,
        confirmDeleteAccount,
        clearReauthenticate: () => panel.update({ reauthenticateAccount: undefined })
    };
}
