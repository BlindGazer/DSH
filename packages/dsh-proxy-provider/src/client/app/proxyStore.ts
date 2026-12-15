import { useSyncExternalStore } from 'react';
import { API_BASE, DEFAULT_TEST_URL } from '../../shared/constants/endpoints.ts';
import type {
    ExportedProxyConfigPayload,
    ProxyProfile,
    ProxyStateSnapshot,
    TestConnectionResult
} from '../../shared/models/ProxyModels.ts';

export interface ProxyClientSnapshot extends ProxyStateSnapshot {
    readonly loading: boolean;
    readonly modalOpen: false | 'models' | 'plugin';
    readonly error: string | null;
}

interface StateReply extends Partial<ProxyStateSnapshot> {
    readonly ok?: boolean;
    readonly error?: string;
}

let refreshGeneration = 0;
let requestId = 0;
let accessDecision = 0;
let lifetime = 0;

function hasText(value?: string | null): boolean {
    return typeof value === 'string' && value.trim() !== '';
}

function optionalString(value?: string): boolean {
    return value === undefined || typeof value === 'string';
}

function validList<T>(items: readonly T[] | undefined, valid: (item: T) => boolean): boolean {
    return Array.isArray(items) && items.every(valid);
}

function validMap(map: Record<string, string | null> | undefined, allowDirect: boolean): boolean {
    if (!map || typeof map !== 'object' || Array.isArray(map)) return false;
    return Object.values(map).every(id => hasText(id) || (allowDirect && id === null));
}

// Частичный снимок не подтверждает доступ и не должен попадать в подписанные компоненты.
function hasState(data: StateReply | null): data is ProxyStateSnapshot {
    if (data?.ok !== true) return false;
    const { config, providers, conflicts, routes } = data;
    return (
        hasText(config?.defaultTestUrl) &&
        validMap(config?.providerBindings, true) &&
        validMap(routes, false) &&
        validList(
            config?.profiles,
            p =>
                hasText(p?.id) &&
                hasText(p.name) &&
                hasText(p.host) &&
                (p.protocol === 'http' || p.protocol === 'https' || p.protocol === 'socks5') &&
                Number.isInteger(p.port) &&
                p.port > 0 &&
                p.port <= 65535 &&
                typeof p.ignoreSslErrors === 'boolean' &&
                typeof p.auth?.enabled === 'boolean' &&
                typeof p.auth.hasCredentials === 'boolean' &&
                typeof p.auth.usernameMask === 'string' &&
                optionalString(p.auth.exportCipher)
        ) &&
        validList(
            providers,
            p =>
                hasText(p?.id) &&
                hasText(p.name) &&
                optionalString(p.bindingId) &&
                optionalString(p.settingsNs) &&
                optionalString(p.baseUrl) &&
                (p.custom === undefined || typeof p.custom === 'boolean') &&
                validList(p.hosts, hasText)
        ) &&
        validList(
            conflicts,
            c =>
                hasText(c?.host) &&
                hasText(c.appliedProfileId) &&
                hasText(c.appliedProfileName) &&
                validList(
                    c.providers,
                    p =>
                        hasText(p?.providerId) &&
                        hasText(p.providerName) &&
                        (p.profileId === null || hasText(p.profileId)) &&
                        hasText(p.profileName)
                )
        )
    );
}

function publishState({ config, providers, conflicts, routes }: ProxyStateSnapshot, id: number): void {
    accessDecision = id;
    proxyStore.publish({ loading: false, config, providers, conflicts, routes, error: null });
}

async function apiFetch<T extends object>(path: string, body?: object, id = ++requestId): Promise<T | null> {
    const headers = { 'x-kpp-client': 'dsh-web-ui' };
    if (body && proxyStore.snapshot.error === 'proxyOwnerRequired') return null;
    try {
        // Как и в Connection, относительный путь сохраняет префикс развертывания Web.
        const response = await fetch(`${API_BASE.slice(1)}${path}`, {
            mode: 'same-origin',
            headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
            ...(body && { method: 'POST', body: JSON.stringify(body) })
        });
        if (response.status === 401 || response.status === 403) {
            // Начало параллельной загрузки не подтверждает, что доступ восстановлен.
            if (id > accessDecision) {
                accessDecision = id;
                if (proxyStore.snapshot.error === 'proxyOwnerRequired') return null;
                lifetime++;
                proxyStore.publish({
                    ...emptySnapshot,
                    modalOpen: proxyStore.snapshot.modalOpen,
                    loading: false,
                    error: 'proxyOwnerRequired'
                });
            }
            return null;
        }
        if (!response.ok && path !== '/test' && (response.status !== 400 || path === '/state')) return null;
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
    get lifetime(): number {
        return lifetime;
    },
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
        accessDecision = requestId;
        lifetime++;
        refreshGeneration++;
    },

    async refresh(): Promise<void> {
        const generation = ++refreshGeneration;
        const id = ++requestId;
        const data = await apiFetch<StateReply>('/state', undefined, id);
        if (generation !== refreshGeneration || id <= accessDecision) return;
        if (hasState(data)) return publishState(data, id);
        if (proxyStore.snapshot.error !== 'proxyOwnerRequired') {
            proxyStore.publish({ loading: false, error: 'Failed to load proxy settings' });
        }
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
    const id = ++requestId;
    const data = await apiFetch<StateReply>(path, body, id);
    if (!hasState(data)) {
        const error = data?.ok === false && typeof data.error === 'string' && data.error ? data.error : fallbackError;
        if (
            path === '/bind' &&
            owner === lifetime &&
            generation === refreshGeneration &&
            proxyStore.snapshot.error !== 'proxyOwnerRequired'
        ) {
            proxyStore.publish({ error });
        }
        throw new Error(error);
    }
    if (owner !== lifetime) return;
    // При пересечении с событием каталога или другой записью порядок ответов не отражает порядок изменений.
    if (generation !== refreshGeneration) return proxyStore.refresh();
    refreshGeneration++;
    publishState(data, id);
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
