import { AsyncLocalStorage } from 'node:async_hooks';
import { STATUS_CODES } from 'node:http';
import { finished } from 'node:stream';
import { ReadableStream } from 'node:stream/web';
import type { StreamOptions } from '@earendil-works/pi-ai';
import { runWithProviderNetwork } from '../../../dsh-proxy-provider/src/host/services/providerNetwork.ts';
import { ProviderRoute } from '../shared/constants/runtime.ts';
import type { OpenAIHubLogEvent } from '../shared/logging.ts';
import { networkDiagnostic } from './oauth-network-error.ts';

export function withHubNetwork<T>(action: () => T): T {
    return runWithProviderNetwork(ProviderRoute, action);
}

type FetchDiagnostic = Pick<
    OpenAIHubLogEvent,
    'requestStage' | 'httpStatus' | 'networkError' | 'errorCauses' | 'networkTimeoutMs' | 'error' | 'message'
>;

function httpFailureMessage(body: string, status: number): string {
    try {
        const data: { error?: { message?: string }; message?: string } | null = JSON.parse(body);
        for (const value of [data?.error?.message, data?.message]) {
            if (typeof value === 'string' && value.trim()) return value;
        }
    } catch {
        // Страница шлюза или произвольный текст не являются описанием ошибки поставщика.
    }
    return `HTTP ${status} ${STATUS_CODES[status] ?? 'Request failed'}`;
}

// Codex читает text() для классификации и повторов. Используем то же чтение и возвращаем pi-ai исходное тело.
class CodexErrorResponse extends Response {
    constructor(
        response: Response,
        private readonly detail: FetchDiagnostic
    ) {
        super(response.body, response);
    }

    override async text() {
        const body = await super.text();
        this.detail.message = httpFailureMessage(body, this.status);
        return body;
    }
}

function transportFailure(error: Error | undefined): FetchDiagnostic {
    return { ...networkDiagnostic(error), error };
}
const activeRequest = new AsyncLocalStorage<(detail: FetchDiagnostic) => void>();

// Без описания и кода pi-ai подставляет событие целиком. Отличаем его от сообщения, которое само похоже на JSON.
export function observeStreamErrors(next: StreamOptions['onProviderStreamEvent']): NonNullable<StreamOptions['onProviderStreamEvent']> {
    return (data, model) => {
        if (data && typeof data === 'object' && 'type' in data && (data.type === 'error' || data.type === 'response.failed')) {
            const response = 'response' in data && data.response && typeof data.response === 'object' ? data.response : {};
            const fields = data.type === 'error' ? data : response;
            const nested = 'error' in fields && fields.error && typeof fields.error === 'object' ? fields.error : {};
            const description = [
                data.type === 'error' && 'message' in data && data.message,
                'message' in nested && nested.message,
                data.type === 'error' && 'code' in data && data.code,
                'code' in nested && nested.code
            ].find((value): value is string => typeof value === 'string' && value.trim().length > 0);
            if (data.type === 'response.failed') activeRequest.getStore()?.({ message: description ?? 'Codex response failed' });
            else activeRequest.getStore()?.({ message: description ? `Codex error: ${description}` : 'Codex stream error' });
        }
        return next?.(data, model);
    };
}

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
        if (report && response.status >= 300) return new CodexErrorResponse(response, detail);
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
