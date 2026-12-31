import { type NotificationInput, publishNotification } from '@kalex/dsh-core';
import { catalogFallbackError, catalogStorageError } from '../../../shared/constants/catalog-errors.ts';
import { type OpenAICodexText, translateOpenAICodex } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import type { AccountSnapshot } from '../../../shared/remote.ts';

// В общей очереди остаются только переводы и публичное имя сохраненной записи, не снимок и не ответ сервера.
export function notifyHub(severity: NotificationInput['severity'], message: OpenAICodexText, name: string) {
    publishNotification({
        source: 'OpenAI Hub',
        severity,
        message: locale => translateOpenAICodex(locale, message, { name })
    });
}

export function notifyLoginFailure(message: 'accountAlreadyConnected' | 'callbackRetry' | 'loginRetry') {
    publishNotification({
        source: 'OpenAI Hub',
        severity: 'error',
        title: locale => translateOpenAICodex(locale, 'loginFailed'),
        message: locale => translateOpenAICodex(locale, message)
    });
}

const catalogMessages = {
    login: {
        ready: 'loginComplete',
        fallback: 'loginCatalogFallback',
        error: 'loginCatalogFailed',
        failed: 'loginCatalogRequestFailed',
        storage: 'loginCatalogStorageFailed'
    },
    manual: {
        ready: 'catalogUpdated',
        fallback: 'catalogFallback',
        error: 'catalogResponseFailed',
        failed: 'catalogRequestFailed',
        storage: 'catalogStorageFailed'
    }
} as const;

export function notifyCatalog(source: keyof typeof catalogMessages, name: string, account?: AccountSnapshot) {
    const status = account?.catalogStatus ?? 'failed';
    const outcome =
        account?.catalogError === catalogStorageError
            ? 'storage'
            : source === 'manual' && account?.catalogError === catalogFallbackError
              ? 'fallback'
              : account?.catalogError
                ? 'error'
                : status;
    notifyHub(outcome === 'ready' ? 'success' : 'error', catalogMessages[source][outcome], name);
}
