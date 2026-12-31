import { publishNotification } from '@kalex/dsh-core';
import { createClientLogger, type DshLogger } from '@kalex/dsh-logger-core';
import { type LoggerTextKey, loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { type LoggerFailureKind, loggerFailureKind } from '../shared/failure.ts';
import type { LoggerSettingsRemote } from '../shared/remote.ts';
import { InvalidLoggerResponse } from './remote.ts';

type Operation = keyof LoggerSettingsRemote;
type Reason = LoggerFailureKind | 'invalid_response';
const actions = { read: 'errorRead', previewPath: 'errorPreview', save: 'errorSave' } satisfies Record<Operation, LoggerTextKey>;
const reasons = {
    conflict: 'errorConflict',
    invalid: 'errorInvalid',
    unavailable: 'errorUnavailable',
    internal: 'errorInternal',
    invalid_response: 'errorResponse'
} satisfies Record<Reason, LoggerTextKey>;

function failureKind(cause: Error | undefined, operation: Operation): Reason {
    if (cause instanceof InvalidLoggerResponse) return 'invalid_response';
    if (!cause) return 'internal';
    const kind = loggerFailureKind(cause);
    // Ошибка кодека или запроса шлюза не доказывает, что хост отклонил каталог.
    if (kind === 'invalid' && cause.message !== `dsh-logger: ${operation} failed (invalid)` && !cause.message.startsWith('Logger path ')) {
        return 'invalid_response';
    }
    return kind;
}

export function reportFailure(logger: DshLogger, operation: Operation, cause: Error | undefined): boolean {
    const kind = failureKind(cause, operation);
    // Ни в один канал не передаём ответ сервера, содержимое настроек или пути пользователя.
    createClientLogger({ sink: (level, message) => console[level](message) }, logger).error(`dsh-logger: ${operation} failed (${kind})`, {
        event: 'logger_settings',
        operation,
        errorCode: kind
    });
    if (operation !== 'read' && kind === 'invalid') return true;
    const reason = reasons[kind];
    publishNotification({
        source: 'Logger',
        severity: 'error',
        manualDismiss: true,
        message: locale => {
            const text = loggerDictionaries[locale];
            return `${text[actions[operation]]} ${text[reason]}`;
        }
    });
    return false;
}

export function warnAboutCleanup(): void {
    publishNotification({
        source: 'Logger',
        severity: 'warning',
        manualDismiss: false,
        message: locale => loggerDictionaries[locale].cleanupFailed
    });
}
