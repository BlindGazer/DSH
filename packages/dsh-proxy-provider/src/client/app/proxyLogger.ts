import { createClientLogger } from '@kalex/dsh-logger-core';

export const proxyLogger = createClientLogger({ sink: (level, message, context) => console[level](message, context) });

// Ни тело запроса, ни исключение транспорта, ни ответ с данными профиля не должны попасть в журнал.
export function reportRequestFailure(
    operation: 'state' | 'config' | 'bind' | 'import' | 'export' | 'test',
    errorCode: 'write_unconfirmed' | 'write_rejected' | 'request_failed' | 'invalid_response'
) {
    proxyLogger.error('Proxy Provider: request failed', { event: 'proxy_request_failed', operation, errorCode });
}
