import { useSyncExternalStore } from 'react';
import { API_BASE, DEFAULT_TEST_URL } from '../../shared/constants/endpoints.ts';
import type {
    DiscoveredProvider,
    ExportedProxyConfigPayload,
    HostConflict,
    ProxyProfile,
    SanitizedProxyConfig,
    TestConnectionResult
} from '../../shared/models/ProxyModels.ts';

export interface ProxyClientSnapshot {
    readonly loading: boolean;
    readonly modalOpen: false | 'models' | 'plugin';
    readonly config: SanitizedProxyConfig;
    readonly providers: readonly DiscoveredProvider[];
    readonly conflicts: readonly HostConflict[];
    readonly routes: Record<string, string>;
    readonly error: string | null;
}

let refreshGeneration = 0;
let lifetime = 0;

async function apiFetch<T extends object>(path: string, body?: object): Promise<T | null> {
    const headers = { 'x-kpp-client': 'dsh-web-ui' };
    const generation = refreshGeneration;
    try {
        // Как и в Connection, относительный путь сохраняет префикс развертывания Web.
        const response = await fetch(`${API_BASE.slice(1)}${path}`, {
            mode: 'same-origin',
            headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
            ...(body && { method: 'POST', body: JSON.stringify(body) })
        });
        if (response.status === 401 || response.status === 403) {
            if (generation === refreshGeneration) {
                proxyStore.cancelRefresh();
                proxyStore.publish({
                    ...emptySnapshot,
                    modalOpen: proxyStore.snapshot.modalOpen,
                    loading: false,
                    error: 'proxyOwnerRequired'
                });
            }
            return null;
        }
        if (!response.ok && response.status !== 400 && path !== '/test') return null;
        return (await response.json()) as T;
    } catch {
        // Не выводим текст ошибки транспорта и фрагменты поврежденного ответа.
        return null;
    }
}

const emptySnapshot: ProxyClientSnapshot = {
    loading: true,
    modalOpen: false,
    config: {
        profiles: [],
        providerBindings: {},
        defaultTestUrl: DEFAULT_TEST_URL
    },
    providers: [],
    conflicts: [],
    routes: {},
    error: null
};

export const proxyStore = {
    snapshot: emptySnapshot,
    listeners: new Set<(snap: ProxyClientSnapshot) => void>(),

    subscribe(fn: (snap: ProxyClientSnapshot) => void): () => void {
        proxyStore.listeners.add(fn);
        return () => {
            proxyStore.listeners.delete(fn);
        };
    },

    publish(patch: Partial<ProxyClientSnapshot>): void {
        proxyStore.snapshot = { ...proxyStore.snapshot, ...patch };
        for (const fn of proxyStore.listeners) {
            try {
                fn(proxyStore.snapshot);
            } catch {
                // Игнорируем ошибки слушателей
            }
        }
    },

    cancelRefresh(): void {
        lifetime++;
        refreshGeneration++;
    },

    async refresh(): Promise<void> {
        const generation = ++refreshGeneration;
        const data = await apiFetch<Partial<ProxyClientSnapshot> & { ok?: boolean }>('/state');
        if (generation !== refreshGeneration) return;
        if (!data?.ok) return proxyStore.publish({ loading: false, error: 'Failed to load proxy settings' });
        proxyStore.publish({
            loading: false,
            config: data.config || proxyStore.snapshot.config,
            providers: data.providers || [],
            conflicts: data.conflicts || [],
            routes: data.routes || {},
            error: null
        });
    },

    async saveConfig(nextConfig: object): Promise<void> {
        return writeConfig('/config', nextConfig, 'Failed to save proxy configuration');
    },

    async bindProvider(providerId: string, profileId: string | null): Promise<void> {
        return writeConfig('/bind', { providerId, profileId: profileId || null }, 'Failed to bind provider proxy');
    },

    async testConnection(profile: ProxyProfile, testUrl?: string): Promise<TestConnectionResult> {
        return (
            (await apiFetch<TestConnectionResult>('/test', { profile, testUrl })) ?? {
                ok: false,
                tcpOk: false,
                httpOk: false,
                failureReason: 'testRequestFailed'
            }
        );
    },

    async exportConfig(
        options: { readonly includeCredentials?: boolean; readonly password?: string } = {}
    ): Promise<ExportedProxyConfigPayload> {
        const data = await apiFetch<{ ok?: boolean; error?: string; exportData?: ExportedProxyConfigPayload }>('/export', options);
        if (!data?.ok || !data.exportData) {
            throw new Error(data?.error || 'Failed to export proxy configuration');
        }
        return data.exportData;
    },

    async importConfig(
        payload: object,
        options: {
            readonly password?: string;
            readonly skipCredentials?: boolean;
        } = {}
    ): Promise<void> {
        return writeConfig(
            '/import',
            {
                payload,
                password: options?.password || '',
                skipCredentials: Boolean(options?.skipCredentials)
            },
            'Failed to import proxy configuration'
        );
    }
};

async function writeConfig(path: string, body: object, fallbackError: string): Promise<void> {
    const owner = lifetime;
    const generation = refreshGeneration;
    const data = await apiFetch<Partial<ProxyClientSnapshot> & { ok?: boolean }>(path, body);
    if (!data?.ok) throw new Error(data?.error || fallbackError);
    if (owner !== lifetime) return;
    // При пересечении с событием каталога или другой записью порядок ответов не отражает порядок изменений.
    if (generation !== refreshGeneration) return proxyStore.refresh();
    refreshGeneration++;
    proxyStore.publish({
        loading: false,
        config: data.config || proxyStore.snapshot.config,
        providers: data.providers || proxyStore.snapshot.providers,
        conflicts: data.conflicts || [],
        routes: data.routes || {},
        error: null
    });
}

function getSnapshot(): ProxyClientSnapshot {
    return proxyStore.snapshot;
}

/**
 * Не пропускаем обновление каталога между отрисовкой карточки и подпиской.
 */
export function useProxyStore(): ProxyClientSnapshot {
    return useSyncExternalStore(proxyStore.subscribe, getSnapshot, getSnapshot);
}
