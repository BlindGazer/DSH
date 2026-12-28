import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import type { AuthMethod } from '../../../../shared/accounts.ts';
import type { OpenAICodexText } from '../../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { DuplicateAccountLoginError } from '../../../../shared/constants/oauth-errors.ts';
import type { AccountSnapshot, OpenAICodexSnapshot } from '../../../../shared/remote.ts';
import { notifyHub } from '../notifyHub.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';
import { useAccountIdentity } from './useAccountIdentity.ts';
export function useCodexSettingsPanel(
    controller: OpenAICodexController,
    text: (key: OpenAICodexText) => string,
    reauthenticateAccount?: Pick<AccountSnapshot, 'accountLabel' | 'authMethod'>,
    onReauthenticationClose?: () => void
) {
    const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const snapshot = state.snapshot;
    const identity = useAccountIdentity(snapshot?.accounts ?? []);
    const [addLoginOpen, setAddLoginOpen] = useState(false),
        [authMethod, setAuthMethod] = useState<AuthMethod>('device-code'),
        [error, setError] = useState<{ detail: string; key: OpenAICodexText } | null>(),
        [busy, setBusy] = useState(false),
        [callbackInFlight, setCallbackInFlight] = useState(false),
        [loginStarted, setLoginStarted] = useState(false),
        [loginPending, setLoginPending] = useState(false),
        [callbackUrl, setCallbackUrl] = useState(''),
        [copyFeedback, setCopyFeedback] = useState<OpenAICodexText>();
    const isReauthentication = Boolean(reauthenticateAccount);
    const loginOpen = addLoginOpen || isReauthentication;
    const activeLabel = reauthenticateAccount?.accountLabel ?? identity.label;
    const activeAuthMethod = reauthenticateAccount?.authMethod ?? authMethod;
    const retryAvailable = snapshot?.retryAvailable && !snapshot.loginErrors;
    const labelId = useId();
    const attempt = useRef(0);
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
    useEffect(() => {
        if (state.status === 'loading') void controller.load();
    }, [controller, state.status]);
    const { reset, reject } = identity;
    const finishLogin = useCallback(() => {
        attempt.current++;
        setBusy(false);
        setError(undefined);
        setAddLoginOpen(false);
        setLoginStarted(false);
        setLoginPending(false);
        setCallbackInFlight(false);
        setCallbackUrl('');
        reset();
        if (isReauthentication) onReauthenticationClose?.();
    }, [isReauthentication, onReauthenticationClose, reset]);
    const handleLoginResult = useCallback(
        (result: OpenAICodexSnapshot) => {
            if (result.loginErrors) {
                reject(result.loginErrors);
                setLoginPending(false);
                setLoginStarted(false);
                setError(undefined);
            } else if (result.status === 'done') {
                finishLogin();
            } else if (result.status === 'error') {
                setLoginPending(false);
                notifyHub('error', 'loginFailed', result.error === DuplicateAccountLoginError ? 'accountAlreadyConnected' : 'loginRetry');
                setError({ detail: result.error, key: 'loginFailed' });
            } else if (result.status === 'waiting' || result.status === 'starting') {
                setLoginStarted(true);
                setLoginPending(true);
            }
        },
        [finishLogin, reject]
    );
    const pollLogin = loginOpen ? loginPending : snapshot?.status === 'starting' || snapshot?.status === 'waiting';
    useEffect(() => {
        if (!pollLogin) return;
        const poll = () => void controller.load(true);
        const timer = window.setInterval(poll, 1000);
        poll();
        return () => window.clearInterval(timer);
    }, [controller, pollLogin]);
    useEffect(() => {
        if (!loginOpen || !loginPending || (snapshot?.status !== 'done' && snapshot?.status !== 'error')) return;
        const timer = window.setTimeout(() => handleLoginResult(snapshot), 0);
        return () => window.clearTimeout(timer);
    }, [handleLoginResult, loginOpen, loginPending, snapshot]);
    const openLogin = () => {
        const pending = snapshot?.status === 'starting' || snapshot?.status === 'waiting';
        setLoginPending(pending);
        setLoginStarted(pending);
        setCallbackUrl('');
        setCopyFeedback(undefined);
        setError(undefined);
        if (isReauthentication) onReauthenticationClose?.();
        setAddLoginOpen(true);
    };
    const closeLogin = () => {
        if (loginStarted || loginPending || snapshot?.status === 'starting' || snapshot?.status === 'waiting' || retryAvailable)
            void controller.cancelLogin().catch(() => undefined);
        finishLogin();
    };
    const submitCallbackUrl = async () => {
        const current = attempt.current;
        const url = callbackUrl.trim();
        if (!url) {
            setError({ detail: '', key: 'callbackFailed' });
            return;
        }
        setBusy(true);
        setCallbackInFlight(true);
        setError(undefined);
        try {
            const result = await controller.submitCallbackUrl(url);
            if (current !== attempt.current) return;
            setCallbackUrl('');
            handleLoginResult(result);
        } catch {
            if (current === attempt.current) setError({ detail: '', key: 'callbackFailed' });
        } finally {
            if (current === attempt.current) {
                setCallbackInFlight(false);
                setBusy(false);
            }
        }
    };
    const retryLogin = async () => {
        const current = attempt.current;
        setBusy(true);
        setError(undefined);
        try {
            const result = await controller.retryLogin();
            if (current === attempt.current) handleLoginResult(result);
        } catch {
            if (current === attempt.current) setError({ detail: '', key: 'loginFailed' });
        } finally {
            if (current === attempt.current) setBusy(false);
        }
    };
    const startLogin = async () => {
        const displayName = isReauthentication ? undefined : identity.displayName.trim() || undefined;
        if (busy || (!isReauthentication && !identity.validate())) return;
        const current = ++attempt.current;
        setBusy(true);
        setError(undefined);
        setLoginStarted(true);
        try {
            const result = await controller.startLogin(activeLabel, activeAuthMethod, isReauthentication, displayName);
            if (current === attempt.current) handleLoginResult(result);
        } catch {
            if (current !== attempt.current) return;
            notifyHub('error', 'loginFailed', 'loginRetry');
            setLoginPending(false);
            setLoginStarted(false);
            setError({ detail: '', key: 'loginFailed' });
        } finally {
            if (current === attempt.current) setBusy(false);
        }
    };
    const loginErrorDetail = error?.key === 'loginFailed' ? error.detail : snapshot?.error;
    const localizedLoginError =
        loginErrorDetail === DuplicateAccountLoginError ? text('accountAlreadyConnected') : loginErrorDetail || text('loginFailed');
    return {
        state,
        snapshotLoginError: localizedLoginError,
        snapshot,
        loginOpen,
        accountName: reauthenticateAccount
            ? accountName(snapshot?.accounts.find(account => account.accountLabel === activeLabel) ?? reauthenticateAccount)
            : identity.displayName,
        authMethod: activeAuthMethod,
        identity,
        retryAvailable,
        callbackError: error?.key === 'callbackFailed' ? text(error.key) : undefined,
        loginError:
            error?.key === 'loginFailed' || (error === undefined && snapshot?.status === 'error' && retryAvailable)
                ? localizedLoginError
                : undefined,
        dismissError: () => setError(null),
        copyError: async () => {
            try {
                await navigator.clipboard.writeText(localizedLoginError);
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
        setCallbackUrl,
        copyFeedback: copyFeedback ? text(copyFeedback) : undefined,
        copyVerificationLink,
        closeLogin,
        openLogin,
        setAuthMethod,
        startLogin,
        submitCallbackUrl,
        retryLogin
    };
}
