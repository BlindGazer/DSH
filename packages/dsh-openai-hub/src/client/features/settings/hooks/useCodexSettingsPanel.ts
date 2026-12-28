import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import type { AuthMethod } from '../../../../shared/accounts.ts';
import type { OpenAICodexText } from '../../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { DuplicateAccountLoginError } from '../../../../shared/constants/oauth-errors.ts';
import type { AccountSnapshot, OpenAICodexSnapshot } from '../../../../shared/remote.ts';
import { notifyHub } from '../notifyHub.ts';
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
    reauthenticateAccount?: Pick<AccountSnapshot, 'accountLabel' | 'authMethod'>,
    onReauthenticationClose?: () => void
) {
    const snapshot = state.snapshot;
    const identity = useAccountIdentity(snapshot?.accounts ?? []);
    const [addLoginOpen, setAddLoginOpen] = useState(false),
        [authMethod, setAuthMethod] = useState<AuthMethod>('device-code'),
        [error, setError] = useState<string | null>(),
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
                // О совпадении аккаунтов контроллер сообщает один раз, даже если окно уже закрыто.
                if (result.error !== DuplicateAccountLoginError) notifyHub('error', 'loginFailed', 'loginRetry');
                setError(result.error && result.error !== DuplicateAccountLoginError ? result.error : null);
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
    const url = callbackUrl.trim();
    const callback = url ? controller.parseCallback(url) : undefined;
    const callbackError = callback && 'issue' in callback ? text(callbackMessages[callback.issue]) : undefined;
    const canSubmitCallback = !busy && Boolean(url) && !callbackError;
    const submitCallbackUrl = async () => {
        if (!canSubmitCallback) return;
        const current = attempt.current;
        rememberAction();
        setBusy(true);
        setCallbackInFlight(true);
        setError(undefined);
        try {
            const result = await controller.submitCallbackUrl(url);
            if (current !== attempt.current) return;
            setCallbackUrl('');
            handleLoginResult(result);
        } catch {
            if (current === attempt.current) notifyHub('error', 'loginFailed', 'callbackRetry');
        } finally {
            if (current === attempt.current) {
                setCallbackInFlight(false);
                setBusy(false);
            }
        }
    };
    const retryLogin = async () => {
        if (busy || !retryAvailable) return;
        const current = attempt.current;
        rememberAction();
        setBusy(true);
        setError(undefined);
        try {
            const result = await controller.retryLogin();
            if (current === attempt.current) handleLoginResult(result);
        } catch {
            if (current === attempt.current) {
                notifyHub('error', 'loginFailed', 'loginRetry');
                setError(null);
            }
        } finally {
            if (current === attempt.current) setBusy(false);
        }
    };
    const startLogin = async () => {
        const displayName = isReauthentication ? undefined : identity.displayName.trim() || undefined;
        if (busy || (!isReauthentication && !identity.validate())) return;
        const current = ++attempt.current;
        rememberAction();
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
            setError(null);
        } finally {
            if (current === attempt.current) setBusy(false);
        }
    };
    const diagnostic = snapshot?.error !== DuplicateAccountLoginError ? snapshot?.error : undefined;
    const loginError = error === undefined && retryAvailable ? diagnostic : error;
    return {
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
        dismissError: () => setError(null),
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
