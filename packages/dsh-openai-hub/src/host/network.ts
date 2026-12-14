import { AsyncLocalStorage } from 'node:async_hooks';
import { finished } from 'node:stream';
import { ReadableStream } from 'node:stream/web';
import { runWithProviderNetwork } from '../../../dsh-proxy-provider/src/host/services/providerNetwork.ts';
import { ProviderRoute } from '../shared/constants/runtime.ts';
import type { OpenAIHubLogEvent } from '../shared/logging.ts';
import { networkDiagnostic } from './oauth-network-error.ts';

export function withHubNetwork<T>(action: () => T): T {
    return runWithProviderNetwork(ProviderRoute, action);
}

type FetchDiagnostic = Pick<
    OpenAIHubLogEvent,
    'requestStage' | 'httpStatus' | 'networkError' | 'errorCauses' | 'networkTimeoutMs' | 'error'
>;

function transportFailure(error: Error | undefined): FetchDiagnostic {
    return { ...networkDiagnostic(error), error };
}
const activeRequest = new AsyncLocalStorage<(detail: FetchDiagnostic) => void>();

// Pi запускает HTTP-запрос при чтении потока. Контекст отдельный даже у параллельных вызовов одного prepared.stream.
export function observeRequest<T>(open: () => AsyncIterable<T>, report: (detail: FetchDiagnostic) => void): AsyncIterable<T> {
    return {
        [Symbol.asyncIterator]() {
            const iterator = activeRequest.run(report, () => open()[Symbol.asyncIterator]());
            return {
                next: () => activeRequest.run(report, () => iterator.next()),
                ...(iterator.return ? { return: iterator.return.bind(iterator) } : {})
            };
        }
    };
}

export const hubFetch: typeof fetch = async (input, init) => {
    const report = activeRequest.getStore();
    report?.({ requestStage: 'fetch' });
    try {
        const response = await withHubNetwork(() => globalThis.fetch(input, init));
        const detail: FetchDiagnostic = {
            requestStage: response.ok ? 'stream' : 'http_response',
            httpStatus: response.status || undefined
        };
        report?.(detail);
        // finished наблюдает за закрытием SSE без второго читателя и не меняет отмену потока.
        if (report && response.ok && response.body instanceof ReadableStream) {
            const unsubscribe = finished(response.body, error => {
                unsubscribe();
                if (error instanceof Error) Object.assign(detail, transportFailure(error));
            });
        }
        return response;
    } catch (error) {
        // После преобразования в событие pi-ai цепочка cause уже недоступна.
        report?.({ requestStage: 'fetch', ...transportFailure(error instanceof Error ? error : undefined) });
        throw error;
    }
};
