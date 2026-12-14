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
let guiSessionToken: string | null = null;
let tokenClaimPromise: Promise<string | null> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function startHeartbeat(): void {
    if (heartbeatTimer || typeof window === 'undefined' || typeof setInterval !== 'function') return;
    heartbeatTimer = setInterval(() => {
        if (!guiSessionToken) return;
        fetch(`${API_BASE}/session`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-kpp-client': 'dsh-web-ui',
                'x-kpp-token': guiSessionToken
            },
            body: JSON.stringify({ action: 'heartbeat' })
        }).catch(() => {});
    }, 4000);

    if (typeof window.addEventListener === 'function') {
        window.addEventListener('beforeunload', () => {
            if (!guiSessionToken) return;
            fetch(`${API_BASE}/session`, {
                method: 'POST',
                keepalive: true,
                headers: {
                    'Content-Type': 'application/json',
                    'x-kpp-client': 'dsh-web-ui',
                    'x-kpp-token': guiSessionToken
                },
                body: JSON.stringify({ action: 'release', token: guiSessionToken })
            }).catch(() => {});
        });
    }
}

async function ensureGuiSessionToken(): Promise<string | null> {
    if (guiSessionToken) return guiSessionToken;
    if (tokenClaimPromise) return tokenClaimPromise;
    tokenClaimPromise = (async () => {
        try {
            const res = await fetch(`${API_BASE}/session`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-kpp-client': 'dsh-web-ui'
                },
                body: JSON.stringify({ action: 'claim' })
            });
            const data = (await res.json()) as { ok?: boolean; token?: string };
            if (data?.ok && typeof data.token === 'string') {
                guiSessionToken = data.token;
                startHeartbeat();
            }
        } catch {
            // Игнорируем ошибку в изолированной тестовой среде
        } finally {
            tokenClaimPromise = null;
        }
        return guiSessionToken;
    })();
    return tokenClaimPromise;
}

async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
    const token = await ensureGuiSessionToken();
    const headers: Record<string, string> = {
        ...(options.headers as Record<string, string> | undefined),
        'x-kpp-client': 'dsh-web-ui',
        ...(token ? { 'x-kpp-token': token } : {})
    };
    return fetch(`${API_BASE}${path}`, {
        ...options,
        headers
    });
}

/**
 * Реактивное клиентское хранилище состояния плагина @kalex/dsh-proxy-provider.
 */
export const proxyStore = {
    snapshot: {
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
    } as ProxyClientSnapshot,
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
        try {
            const res = await apiFetch('/state');
            const data = (await res.json()) as Partial<ProxyClientSnapshot> & {
                ok?: boolean;
            };
            if (generation !== refreshGeneration) return;
            if (!res.ok || !data?.ok) throw new Error('Failed to load proxy settings');
            proxyStore.publish({
                loading: false,
                config: data.config || proxyStore.snapshot.config,
                providers: data.providers || [],
                conflicts: data.conflicts || [],
                routes: data.routes || {},
                error: null
            });
        } catch (err) {
            if (generation !== refreshGeneration) return;
            proxyStore.publish({
                loading: false,
                error: err instanceof Error ? err.message : 'Failed to load proxy settings'
            });
        }
    },

    async saveConfig(nextConfig: object): Promise<void> {
        return writeConfig('/config', nextConfig, 'Failed to save proxy configuration');
    },

    async bindProvider(providerId: string, profileId: string | null): Promise<void> {
        return writeConfig('/bind', { providerId, profileId: profileId || null }, 'Failed to bind provider proxy');
    },

    async testConnection(profile: ProxyProfile, testUrl?: string): Promise<TestConnectionResult> {
        const res = await apiFetch('/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profile, testUrl })
        });
        return (await res.json()) as TestConnectionResult;
    },

    async exportConfig(
        options: { readonly includeCredentials?: boolean; readonly password?: string } = {}
    ): Promise<ExportedProxyConfigPayload> {
        const res = await apiFetch('/export', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(options)
        });
        const data = (await res.json()) as {
            ok?: boolean;
            error?: string;
            exportData?: ExportedProxyConfigPayload;
        };
        if (!res.ok || !data.ok || !data.exportData) {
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
    const res = await apiFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = (await res.json()) as Partial<ProxyClientSnapshot> & { ok?: boolean };
    if (!res.ok || !data?.ok) throw new Error(data?.error || fallbackError);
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
