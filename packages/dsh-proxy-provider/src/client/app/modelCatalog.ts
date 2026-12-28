import { proxyLogger } from './proxyLogger.ts';
import { proxyStore } from './proxyStore.ts';

export interface ModelDirectories {
    readCatalog(): Promise<{
        readonly status: 'ready' | 'error' | 'loading' | 'idle';
        readonly value: { readonly routableProviders: readonly string[] } | null;
    }>;
}

// Каталог DSH сам обновляется при llm/models-updated. Присоединяемся к его запросу
// после синхронной рассылки события, не вызывая повторное обнаружение моделей.
export function observeCatalog(directories: ModelDirectories) {
    let revision = 0;
    // После отказа новое чтение запускает подписка на подтвержденное восстановление доступа.
    const current = (request: number) => request === revision && proxyStore.snapshot.error !== 'proxyOwnerRequired';
    return {
        refresh() {
            const request = ++revision;
            void Promise.resolve().then(async () => {
                if (!current(request)) return;
                let routableProviders: ReadonlySet<string> | null = null;
                let errorCode: 'catalog_error' | 'invalid_catalog' | 'request_failed' | undefined;
                try {
                    const result = await directories.readCatalog();
                    const ids = result.value?.routableProviders;
                    if (result.status === 'error') errorCode = 'catalog_error';
                    else if (result.status === 'ready' && Array.isArray(ids) && ids.every(id => typeof id === 'string' && id.trim())) {
                        routableProviders = new Set(ids);
                    } else if (result.status !== 'idle' && result.status !== 'loading') errorCode = 'invalid_catalog';
                } catch {
                    errorCode = 'request_failed';
                }
                if (!current(request)) return;
                if (errorCode)
                    proxyLogger.error('Proxy Provider: model catalog unavailable', {
                        event: 'model_catalog',
                        operation: 'readCatalog',
                        errorCode
                    });
                proxyStore.publish({ routableProviders });
            });
        },
        dispose() {
            revision++;
        }
    };
}
