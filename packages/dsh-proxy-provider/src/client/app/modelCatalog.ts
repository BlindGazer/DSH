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
    return {
        refresh() {
            const request = ++revision;
            void Promise.resolve().then(async () => {
                if (request !== revision) return;
                let routableProviders: ReadonlySet<string> | null = null;
                try {
                    const result = await directories.readCatalog();
                    const ids = result.value?.routableProviders;
                    if (result.status === 'ready' && Array.isArray(ids) && ids.every(id => typeof id === 'string' && id.trim())) {
                        routableProviders = new Set(ids);
                    }
                } catch {
                    // Вместо текста ошибки DSH показываем безопасное пояснение и полный список.
                }
                if (request === revision && proxyStore.snapshot.error !== 'proxyOwnerRequired') proxyStore.publish({ routableProviders });
            });
        },
        dispose() {
            revision++;
        }
    };
}
