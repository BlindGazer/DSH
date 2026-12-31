import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import type { AuthMethod } from '../../../../shared/accounts.ts';
import type { OpenAICodexText } from '../../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { DuplicateAccountLoginError } from '../../../../shared/constants/oauth-errors.ts';
import type { AccountSnapshot, OpenAICodexSnapshot } from '../../../../shared/remote.ts';
import { notifyLoginFailure } from '../notifyHub.ts';
import type { CodexClientState, OpenAICodexController } from '../openAICodexRuntime.ts';
import { useAccountIdentity } from './useAccountIdentity.ts';
import { useHubActionFocus } from './useHubActionFocus.ts';

const callbackMessages = {
    invalid_url: 'callbackFailed',
    invalid_endpoint: 'callbackEndpoint',
    missing_code: 'callbackMissingCode',
    missing_state: 'callbackMissingState',
    duplicate_code: 'callbackDuplicateCode',
    duplicate_state: 'callbackDuplicateState'
} as const;

export function useCodexSettingsPanel(
    controller: OpenAICodexController,
    state: CodexClientState,
    text: (key: OpenAICodexText) => string,
    active: boolean,
    reauthenticateAccount?: Pick<AccountSnapshot, 'accountLabel' | 'authMethod'>,
    onReauthenticationClose?: () => void
) {
    const snapshot = state.snapshot;
    const { session } = controller;
    const { login } = session;
    const form = useSyncExternalStore(login.subscribe, login.getSnapshot, login.getSnapshot);
    const identity = useAccountIdentity(snapshot?.accounts ?? [], form.identity, login.update);
    const { addLoginOpen, authMethod, error, busy, callbackInFlight, loginStarted, loginPending, callbackUrl } = form;
    const [copyFeedback, setCopyFeedback] = useState<OpenAICodexText>();
    const isReauthentication = Boolean(reauthenticateAccount);
    const loginOpen = active && (addLoginOpen || isReauthentication);
    const activeLabel = reauthenticateAccount?.accountLabel ?? identity.label;
    const activeAuthMethod = reauthenticateAccount?.authMethod ?? authMethod;
    const retryAvailable = snapshot?.retryAvailable && !snapshot.loginErrors;
    const labelId = useId();
    const actionsRef = useRef<HTMLDivElement>(null);
    const addRef = useRef<HTMLDivElement>(null);
    const adding = useRef(false);
    useLayoutEffect(() => {
        if (active && adding.current && !loginOpen && document.activeElement === document.body)
            addRef.current?.querySelector('button')?.focus();
        adding.current = active && addLoginOpen;
    }, [active, addLoginOpen, loginOpen]);
    const rememberAction = useHubActionFocus(busy);
    const copyVerificationLink = async () => {
        const verificationUri = snapshot?.verificationUri;
        if (!verificationUri) return;
        try {
            await navigator.clipboard.writeText(verificationUri);
            setCopyFeedback('verificationLinkCopied');
        } catch {
            setCopyFeedback('verificationLinkCopyFailed');
        }
    };
    const { reject } = identity;
    const finishLogin = useCallback(() => {
        session.nextLoginAttempt();
        login.reset();
        if (isReauthentication) onReauthenticationClose?.();
    }, [isReauthentication, onReauthenticationClose, session, login]);
    const handleLoginResult = useCallback(
        (result: OpenAICodexSnapshot) => {
            if (result.loginErrors) {
                reject(result.loginErrors);
                login.update({ loginPending: false, loginStarted: false, error: undefined });
            } else if (result.status === 'done') {
                finishLogin();
            } else if (result.status === 'error') {
                // Окончательный результат принадлежит контроллеру, промежуточный отказ допускает повтор из формы.
                if (result.retryAvailable) notifyLoginFailure('loginRetry');
                login.update({
                    loginPending: false,
                    error: result.error && result.error !== DuplicateAccountLoginError ? result.error : null
                });
            } else if (result.status === 'waiting' || result.status === 'starting') {
                login.update({ loginStarted: true, loginPending: true });
            }
        },
        [finishLogin, reject, login]
    );
    const pollLogin = active && (loginOpen ? loginPending : snapshot?.status === 'starting' || snapshot?.status === 'waiting');
    useLayoutEffect(() => {
        // Опрос может убрать ссылку подтверждения без нажатия кнопки. Не трогаем фокус на отмене или уведомлении.
        if (!loginOpen || !loginPending || snapshot?.status !== 'error' || document.activeElement !== document.body) return;
        actionsRef.current?.querySelector<HTMLButtonElement>('button:last-child:enabled')?.focus();
    }, [loginOpen, loginPending, snapshot?.status]);
    const openLabel = isReauthentication ? '' : session.panel.getSnapshot().openAccountLabel;
    useEffect(() => {
        if (active) session.polling.sync(snapshot?.accounts ?? [], openLabel, pollLogin);
    }, [active, session, snapshot?.accounts, openLabel, pollLogin]);
    useEffect(() => {
        if (!loginOpen || !loginPending || (snapshot?.status !== 'done' && snapshot?.status !== 'error')) return;
        const timer = window.setTimeout(() => handleLoginResult(snapshot), 0);
        return () => window.clearTimeout(timer);
    }, [handleLoginResult, loginOpen, loginPending, snapshot]);
    const openLogin = () => {
        const pending = snapshot?.status === 'starting' || snapshot?.status === 'waiting';
        setCopyFeedback(undefined);
        if (isReauthentication) onReauthenticationClose?.();
        login.update({ loginPending: pending, loginStarted: pending, callbackUrl: '', error: undefined, addLoginOpen: true });
    };
    const closeLogin = () => {
        if (loginStarted || loginPending || snapshot?.status === 'starting' || snapshot?.status === 'waiting' || retryAvailable)
            void controller.cancelLogin().catch(() => undefined);
        finishLogin();
    };
    const url = callbackUrl.trim();
    const callback = url ? controller.parseCallback(url) : undefined;
    const callbackError = callback && 'issue' in callback ? text(callbackMessages[callback.issue]) : undefined;
    const canSubmitCallback = !busy && Boolean(url) && !callbackError;
    const submitCallbackUrl = async () => {
        if (!canSubmitCallback || login.getSnapshot().busy) return;
        const current = session.loginAttempt;
        rememberAction();
        login.update({ busy: true, callbackInFlight: true, error: undefined });
        try {
            const result = await controller.submitCallbackUrl(url);
            if (current !== session.loginAttempt) return;
            login.update({ callbackUrl: '' });
            handleLoginResult(result);
        } catch {
            if (current === session.loginAttempt) notifyLoginFailure('callbackRetry');
        } finally {
            if (current === session.loginAttempt) login.update({ callbackInFlight: false, busy: false });
        }
    };
    const retryLogin = async () => {
        if (login.getSnapshot().busy || !retryAvailable) return;
        const current = session.loginAttempt;
        rememberAction();
        login.update({ busy: true, error: undefined });
        try {
            const result = await controller.retryLogin();
            if (current === session.loginAttempt) handleLoginResult(result);
        } catch {
            if (current === session.loginAttempt) {
                notifyLoginFailure('loginRetry');
                login.update({ error: null });
            }
        } finally {
            if (current === session.loginAttempt) login.update({ busy: false });
        }
    };
    const startLogin = async () => {
        const displayName = isReauthentication ? undefined : identity.displayName.trim() || undefined;
        if (login.getSnapshot().busy || (!isReauthentication && !identity.validate())) return;
        const current = session.nextLoginAttempt();
        rememberAction();
        login.update({ busy: true, error: undefined, loginStarted: true });
        try {
            const result = await controller.startLogin(activeLabel, activeAuthMethod, isReauthentication, displayName);
            if (current === session.loginAttempt) handleLoginResult(result);
        } catch {
            if (current !== session.loginAttempt) return;
            notifyLoginFailure('loginRetry');
            login.update({ loginPending: false, loginStarted: false, error: null });
        } finally {
            if (current === session.loginAttempt) login.update({ busy: false });
        }
    };
    const diagnostic = snapshot?.error !== DuplicateAccountLoginError ? snapshot?.error : undefined;
    const loginError = error === undefined && retryAvailable ? diagnostic : error;
    return {
        actionsRef,
        addRef,
        snapshotLoginError: snapshot?.status === 'error' && !snapshot.loginErrors ? diagnostic : undefined,
        snapshot,
        loginOpen,
        accountName: reauthenticateAccount
            ? accountName(snapshot?.accounts.find(account => account.accountLabel === activeLabel) ?? reauthenticateAccount)
            : identity.displayName,
        authMethod: activeAuthMethod,
        identity,
        retryAvailable,
        callbackError,
        canSubmitCallback,
        loginError,
        dismissError: () => login.update({ error: null }),
        copyError: async () => {
            if (!loginError) return;
            try {
                await navigator.clipboard.writeText(loginError);
                setCopyFeedback('copied');
            } catch {
                setCopyFeedback('copyErrorFailed');
            }
        },
        busy,
        signingIn: (callbackInFlight || snapshot?.status === 'starting') && snapshot?.status !== 'error' && snapshot?.status !== 'done',
        loginStarted,
        isReauthentication,
        labelId,
        callbackUrl,
        setCallbackUrl: (value: string) => login.update({ callbackUrl: value }),
        copyFeedback: copyFeedback ? text(copyFeedback) : undefined,
        copyVerificationLink,
        closeLogin,
        openLogin,
        setAuthMethod: (value: AuthMethod) => login.update({ authMethod: value }),
        startLogin,
        submitCallbackUrl,
        retryLogin
    };
}
