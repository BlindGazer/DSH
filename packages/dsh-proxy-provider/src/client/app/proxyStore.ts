import { useSyncExternalStore } from 'react';
import { API_BASE, DEFAULT_TEST_URL } from '../../shared/constants/endpoints.ts';
import { proxyDictionaries } from '../../shared/constants/localizations/ProxyLocalization.ts';
import type {
    ExportedProxyConfigPayload,
    ProxyProfile,
    ProxyStateSnapshot,
    TestConnectionResult
} from '../../shared/models/ProxyModels.ts';
import { profileSession } from '../features/profiles/profileSession.ts';
import { reportRequestFailure } from './proxyLogger.ts';
import { notifyProxy } from './proxyNotifications.ts';

interface PendingBinding {
    readonly providerId: string;
    readonly source: 'form' | 'card';
}

export interface ProxyClientSnapshot extends ProxyStateSnapshot {
    readonly loading: boolean;
    readonly writing: false | { readonly phase: 'pending' | 'refreshing'; readonly binding: PendingBinding | undefined };
    readonly modalOpen: false | 'models';
    readonly error: string | null;
    readonly routableProviders: ReadonlySet<string> | null | undefined;
}

export function bindingProvider({ writing }: ProxyClientSnapshot, source: PendingBinding['source']) {
    return writing && writing.binding?.source === source ? writing.binding.providerId : undefined;
}

export function hasCurrentSettings(snap: ProxyClientSnapshot): boolean {
    return !snap.loading && snap.error !== 'proxyOwnerRequired' && snap.error !== 'Failed to load proxy settings';
}

interface StateReply extends Partial<ProxyStateSnapshot> {
    readonly ok?: boolean;
    readonly error?: string;
}

// Даже успешная сверка не доказывает, кто изменил настройки. Не предлагаем повторить такую запись.
export class UnconfirmedWriteError extends Error {}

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
function hasState(data: StateReply | null | undefined): data is ProxyStateSnapshot {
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
                !Object.hasOwn(p.auth, 'password') &&
                !Object.hasOwn(p.auth, 'username') &&
                !Object.hasOwn(p.auth, 'cipher') &&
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

function publishState(
    { config, providers, conflicts, routes }: ProxyStateSnapshot,
    id: number,
    writing: ProxyClientSnapshot['writing'] = false
): void {
    accessDecision = id;
    proxyStore.publish({ loading: false, writing, config, providers, conflicts, routes, error: null });
}

// Самостоятельный отзыв новее уже начатых запросов. Для ответа сервера важен порядок отправки.
export function revokeAccess(id = ++requestId): void {
    if (id <= accessDecision) return;
    accessDecision = id;
    if (proxyStore.snapshot.error !== 'proxyOwnerRequired') proxyStore.publish({ error: 'proxyOwnerRequired' });
}

// undefined: запрос не отправлен или отвергнут. При null неизвестно, успел ли Host применить изменение.
async function apiFetch<T extends object>(path: string, body?: object, id = ++requestId): Promise<T | null | undefined> {
    const headers = { 'x-kpp-client': 'dsh-web-ui' };
    if (body && !hasCurrentSettings(proxyStore.snapshot)) return;
    try {
        // Как и в Connection, относительный путь сохраняет префикс развертывания Web.
        const response = await proxyStore.request(`${API_BASE.slice(1)}${path}`, {
            mode: 'same-origin',
            headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
            ...(body && { method: 'POST', body: JSON.stringify(body) })
        });
        if (response.status === 401 || response.status === 403) {
            revokeAccess(id);
            return;
        }
        if (!response.ok && path !== '/test') {
            // Сервер может упасть уже после записи, например при перестроении маршрутов.
            if (response.status >= 500) return null;
            if (response.status !== 400 || path === '/state') return;
            const failure: (T & { readonly ok?: boolean }) | undefined = await response.json().catch(() => undefined);
            return failure?.ok === false ? failure : undefined;
        }
        return (await response.json()) as T;
    } catch {
        // Не выводим текст ошибки транспорта и фрагменты поврежденного ответа.
        return null;
    }
}

const emptySnapshot: ProxyClientSnapshot = {
    routableProviders: undefined,
    writing: false,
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
    request: (url: string, init: RequestInit) => fetch(url, init),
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
        if (patch.error === 'proxyOwnerRequired') {
            lifetime++;
            profileSession.clear();
            patch = { ...emptySnapshot, loading: false, modalOpen: proxyStore.snapshot.modalOpen, error: 'proxyOwnerRequired' };
        }
        proxyStore.snapshot = { ...proxyStore.snapshot, ...patch };
        for (const fn of proxyStore.listeners) {
            try {
                fn(proxyStore.snapshot);
            } catch {
                // Игнорируем ошибки слушателей
            }
        }
    },

    cancelRefresh(modalOpen: ProxyClientSnapshot['modalOpen'] = false): void {
        lifetime++;
        accessDecision = requestId;
        refreshGeneration++;
        profileSession.clear();
        proxyStore.publish({ ...emptySnapshot, modalOpen });
    },

    async refresh(): Promise<void> {
        const generation = ++refreshGeneration;
        const id = ++requestId;
        const data = await apiFetch<StateReply>('/state', undefined, id);
        if (generation !== refreshGeneration || id <= accessDecision) return;
        // Только последнее чтение снимает блокировку после пересечения записи с обновлением каталога.
        const current = proxyStore.snapshot.writing;
        const writing = current && current.phase === 'pending' ? current : false;
        if (hasState(data)) return publishState(data, id, writing);
        if (proxyStore.snapshot.error !== 'proxyOwnerRequired') {
            reportRequestFailure('state', data ? 'invalid_response' : 'request_failed');
            proxyStore.publish({ loading: false, writing, error: 'Failed to load proxy settings' });
        }
    },

    async saveConfig(nextConfig: object): Promise<void> {
        await writeConfig('config', nextConfig, 'Failed to save proxy configuration');
    },

    async bindProvider(providerId: string, profileId: string | null, source: PendingBinding['source'] = 'form'): Promise<void> {
        const owner = lifetime;
        try {
            await writeConfig('bind', { providerId, profileId: profileId || null }, 'Failed to bind provider proxy', {
                providerId,
                source
            });
        } catch (error) {
            if (owner === lifetime)
                notifyProxy(error instanceof UnconfirmedWriteError ? 'bindUnconfirmed' : 'Failed to bind provider proxy', 'error');
            throw error;
        }
    },

    async testConnection(profile: ProxyProfile, testUrl?: string): Promise<TestConnectionResult> {
        const owner = lifetime;
        const result = await apiFetch<TestConnectionResult>('/test', { profile, testUrl });
        if (
            !result ||
            typeof result.ok !== 'boolean' ||
            typeof result.tcpOk !== 'boolean' ||
            typeof result.httpOk !== 'boolean' ||
            (result.failureReason !== undefined &&
                (typeof result.failureReason !== 'string' ||
                    !result.failureReason.startsWith('test') ||
                    !Object.hasOwn(proxyDictionaries.ru, result.failureReason))) ||
            [result.tcpLatencyMs, result.tcpTimeoutMs, result.latencyMs, result.status].some(
                value => value !== undefined && !Number.isFinite(value)
            )
        ) {
            if (owner === lifetime && hasCurrentSettings(proxyStore.snapshot))
                reportRequestFailure('test', result ? 'invalid_response' : 'request_failed');
            return {
                ok: false,
                tcpOk: false,
                httpOk: false,
                failureReason: 'testRequestFailed'
            };
        }
        return result;
    },

    async exportConfig(
        options: { readonly includeCredentials?: boolean; readonly password?: string } = {}
    ): Promise<ExportedProxyConfigPayload> {
        const owner = lifetime;
        const data = await apiFetch<{ ok?: boolean; error?: string; exportData?: ExportedProxyConfigPayload }>('/export', options);
        if (!data?.ok || !data.exportData) {
            if (owner === lifetime && hasCurrentSettings(proxyStore.snapshot))
                reportRequestFailure('export', data?.ok ? 'invalid_response' : 'request_failed');
            throw new Error(safeError(data?.error, 'Failed to export proxy configuration'));
        }
        return data.exportData;
    },

    async importConfig(
        payload: object,
        options: {
            readonly password?: string;
            readonly skipCredentials?: boolean;
        } = {}
    ): Promise<number | undefined> {
        const confirmed = await writeConfig(
            'import',
            {
                payload,
                password: options?.password || '',
                skipCredentials: Boolean(options?.skipCredentials)
            },
            'Failed to import proxy configuration'
        );
        return confirmed?.config.profiles.length;
    }
};

// Даже ответ HTTP 400 не должен переносить произвольное содержимое запроса в интерфейс.
export function safeError(message: string | undefined, fallback: string): string {
    return typeof message === 'string' && Object.hasOwn(proxyDictionaries.ru, message) ? message : fallback;
}

async function writeConfig(
    operation: 'config' | 'bind' | 'import',
    body: object,
    fallbackError: string,
    binding?: PendingBinding
): Promise<ProxyStateSnapshot | undefined> {
    // Один замок для карточек и обеих форм. Отложенный полный /config нельзя ставить в очередь:
    // его providerBindings уже устареют к окончанию предыдущего /bind.
    if (proxyStore.snapshot.writing || !hasCurrentSettings(proxyStore.snapshot)) throw new Error(fallbackError);
    const owner = lifetime;
    const generation = refreshGeneration;
    const id = ++requestId;
    proxyStore.publish({ writing: { phase: 'pending', binding } });
    const data = await apiFetch<StateReply>(`/${operation}`, body, id);
    if (!hasState(data)) {
        const error = safeError(data?.ok === false ? data.error : undefined, fallbackError);
        if (owner === lifetime) {
            const unconfirmed = data !== undefined && data?.ok !== false;
            reportRequestFailure(operation, unconfirmed ? 'write_unconfirmed' : 'write_rejected');
            if (unconfirmed) {
                // Потерянный ответ не означает откат. Не повторяем запись и не позволяем следующей затереть её.
                await reconcileWrite(binding);
                throw new UnconfirmedWriteError(error);
            }
            proxyStore.publish({ writing: false });
        }
        throw new Error(error);
    }
    if (owner !== lifetime) return;
    if (generation !== refreshGeneration) {
        // Host подтвердил запись: черновик уже можно очистить. Следующие изменения блокирует
        // writing до актуального чтения, которое может завершиться раньше этой сверки.
        void reconcileWrite(binding);
    } else {
        refreshGeneration++;
        publishState(data, id);
    }
    return data;
}

function reconcileWrite(binding: PendingBinding | undefined): Promise<void> {
    proxyStore.publish({ writing: { phase: 'refreshing', binding } });
    return proxyStore.refresh();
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
