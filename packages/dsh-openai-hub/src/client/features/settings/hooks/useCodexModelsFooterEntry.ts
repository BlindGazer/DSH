import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AccountSnapshot } from '../../../../shared/remote.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';
import { useCodexState } from '../openAICodexRuntime.ts';
export function useCodexModelsFooterEntry(controller: OpenAICodexController) {
    const [openAccountLabel, setOpenAccountLabel] = useState('');
    const [accountActionPendingLabel, setAccountActionPendingLabel] = useState('');
    const [deleteConfirmLabel, setDeleteConfirmLabel] = useState('');
    const [reauthenticateAccount, setReauthenticateAccount] = useState<Pick<AccountSnapshot, 'accountLabel' | 'authMethod'> | undefined>();
    const clearReauthenticate = useCallback(() => setReauthenticateAccount(undefined), []);
    const state = useCodexState(controller);
    // Пока идет вход, снимок уже запрашивает панель авторизации.
    const initializing =
        state.snapshot?.status !== 'waiting' &&
        state.snapshot?.status !== 'starting' &&
        state.snapshot?.accounts.some(account => account.catalogStatus === 'fallback') === true;
    const accounts: readonly AccountSnapshot[] = state.snapshot?.accounts ?? [];
    const footerRef = useRef<HTMLDivElement>(null);
    // При закрытии окна Core возвращает фокус до возобновления обработки событий React.
    useLayoutEffect(() => {
        const root = footerRef.current;
        const view = root?.ownerDocument.defaultView;
        if (!root || !view) return;
        let frame = 0;
        const reveal = ({ target }: FocusEvent) => {
            if (!(target instanceof view.HTMLButtonElement) || target.closest('[role="dialog"], aside[data-queued]')) return;
            view.cancelAnimationFrame(frame);
            frame = view.requestAnimationFrame(() => {
                const doc = target.ownerDocument;
                if (doc.activeElement !== target) return;
                const notice = doc.querySelector('aside[data-queued]:not([data-inline])')?.getBoundingClientRect();
                if (!notice) return;
                const box = target.getBoundingClientRect();
                if (box.bottom <= notice.top || box.right <= notice.left || box.left >= notice.right) return;
                root.dataset.covered = 'true';
                target.scrollIntoView({ block: 'center', inline: 'nearest' });
            });
        };
        root.addEventListener('focusin', reveal);
        return () => {
            view.cancelAnimationFrame(frame);
            root.removeEventListener('focusin', reveal);
        };
    }, []);
    const previous = useRef({ label: '', signingIn: false });
    // После входа кнопка может исчезнуть вместе с предупреждением или появиться в заново открытом окне.
    useLayoutEffect(() => {
        const label = openAccountLabel || deleteConfirmLabel || reauthenticateAccount?.accountLabel || '';
        const { label: lastLabel, signingIn } = previous.current;
        const root = footerRef.current;
        if (signingIn && !reauthenticateAccount && openAccountLabel) {
            root?.querySelector<HTMLButtonElement>('[data-panel-sign-in] button')?.focus();
        } else if (lastLabel && openAccountLabel && lastLabel !== openAccountLabel) {
            root?.querySelector<HTMLButtonElement>('[data-action="rename"] button')?.focus();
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
    }, [openAccountLabel, deleteConfirmLabel, reauthenticateAccount]);
    useEffect(() => {
        if (document.visibilityState === 'visible' || controller.getSnapshot().status === 'loading') void controller.load(true);
    }, [controller]);
    useEffect(() => {
        if (!initializing) return undefined;
        const refresh = () => {
            if (document.visibilityState === 'visible') void controller.load(true);
        };
        const timer = window.setInterval(refresh, 2500);
        const visibility = () => {
            if (document.visibilityState === 'visible') refresh();
        };
        document.addEventListener('visibilitychange', visibility);
        return () => {
            if (timer !== undefined) window.clearInterval(timer);
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [controller, initializing]);
    const onAccountRenamed = (previousLabel: string, newLabel: string) => {
        setOpenAccountLabel(current => (current === previousLabel ? newLabel : current));
    };
    const reauthenticate = (account: AccountSnapshot) =>
        setReauthenticateAccount({ accountLabel: account.accountLabel, authMethod: account.authMethod });
    const cancelDeleteAccount = () => {
        if (!accountActionPendingLabel) setDeleteConfirmLabel('');
    };
    const confirmDeleteAccount = async (accountLabel: string) => {
        if (deleteConfirmLabel !== accountLabel) return;
        setAccountActionPendingLabel(accountLabel);
        try {
            await controller.deleteAccount(accountLabel);
            if (reauthenticateAccount?.accountLabel === accountLabel) setReauthenticateAccount(undefined);
            setDeleteConfirmLabel('');
        } catch {
            // Контроллер уже сообщил об отказе. Оставляем окно открытым для повтора.
        } finally {
            setAccountActionPendingLabel('');
        }
    };
    return {
        state,
        footerRef,
        accounts,
        openAccountLabel,
        setOpenAccountLabel,
        onAccountRenamed,
        accountActionPendingLabel,
        deleteConfirmLabel,
        reauthenticateAccount,
        reauthenticate,
        requestDeleteAccount: setDeleteConfirmLabel,
        cancelDeleteAccount,
        confirmDeleteAccount,
        clearReauthenticate
    };
}
