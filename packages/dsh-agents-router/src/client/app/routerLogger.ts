import { createClientLogger } from '@kalex/dsh-logger-core';

export const routerLogger = createClientLogger({ sink: (level, message, context) => console[level](message, context) });

type Operation = 'load_state' | 'save_project' | 'load_log' | 'copy_log' | 'delete_log' | 'open_file' | 'project_action';

export class InvalidRouterResponse extends Error {}

// Сопоставляем точные причины из JSON сервера. Не показываем произвольный текст даже при знакомом префиксе.
const refusalKeys = new Map([
    ['session is not active in this DSH process', 'inactiveSession'],
    ['rule file is not available in this session', 'ruleFileMissing'],
    ['workspace file opening is unavailable', 'fileOpeningUnavailable'],
    ['workset can only be changed from the UI while the session is truly idle', 'worksetBusy'],
    ['workset can only be reset while the session is truly idle', 'resetBusy']
]);

export function reportProjectFailure(operation: Operation, cause?: Error): string {
    const invalid = cause instanceof InvalidRouterResponse;
    // В диагностике не должно быть содержимого ответа, путей, идентификатора сессии или текста лога.
    routerLogger.error('Agents Router project operation failed', {
        event: 'router_project',
        operation,
        errorCode: invalid ? 'invalid_response' : operation === 'copy_log' ? 'clipboard_failed' : 'request_failed'
    });
    if (invalid && operation === 'load_state') return 'invalidRouterState';
    if (cause && /^HTTP [45]\d{2}$/.test(cause.message)) return cause.message;
    return refusalKeys.get(cause?.message ?? '') ?? 'routerRequestFailed';
}
