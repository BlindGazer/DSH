import { BUILTIN_PROVIDER_ENDPOINTS, DEFAULT_PROVIDER_IDS } from '../constants/endpoints.ts';
import type { DiscoveredProvider, HostConflict, KalexProviderProxyConfig, ProxyProfile } from '../models/ProxyModels.ts';
import { resolveProviderHosts } from './hostUtils.ts';

// У каждого контроллера своя история обнаружения. Порядок карточек не меняем.
export function createRouteOrder() {
    const priority = new Map<string, number>(DEFAULT_PROVIDER_IDS.map((id, index) => [id, index]));
    function prepare(rows: readonly DiscoveredProvider[], bindings: KalexProviderProxyConfig['providerBindings']) {
        for (const { id } of rows) {
            if (!priority.has(id)) priority.set(id, priority.size);
        }
        // Показываем старую привязку, не меняя сохраняемый снимок при правке других профилей.
        const legacy = bindings.deepseek && !priority.has('deepseek') && !Object.hasOwn(bindings, 'deepseek-official');
        const providers = legacy ? rows.map(row => (row.id === 'deepseek-official' ? { ...row, bindingId: 'deepseek' } : row)) : rows;
        const ordered = providers.toSorted((a, b) => (priority.get(a.id) ?? 0) - (priority.get(b.id) ?? 0));
        return { providers, ordered };
    }
    return { prepare, has: (id: string) => priority.has(id) };
}

interface HostRoutingEntry {
    readonly providerId: string;
    readonly providerName: string;
    readonly profileId: string | null;
    readonly profileName: string;
    readonly settingsSignature: string;
}

function profileSettingsSignature(profile: ProxyProfile | null): string {
    if (!profile) return 'direct';
    return JSON.stringify({
        protocol: (profile.protocol || 'http').toLowerCase(),
        host: (profile.host || '').toLowerCase(),
        port: Number(profile.port),
        authEnabled: Boolean(profile.auth?.enabled),
        username: profile.auth?.username ?? '',
        password: profile.auth?.password ?? '',
        cipher: profile.auth?.cipher ?? '',
        ignoreSslErrors: Boolean(profile.ignoreSslErrors)
    });
}

/**
 * Компилирует таблицу маршрутизации хостов в профили прокси и выявляет конфликты доменов между провайдерами.
 */
export function compileRoutingTable(
    providers: readonly DiscoveredProvider[],
    config: KalexProviderProxyConfig,
    standalone = true
): {
    readonly hostToProfile: Map<string, ProxyProfile>;
    readonly routes: Record<string, string>;
    readonly conflicts: HostConflict[];
} {
    const profilesById = new Map<string, ProxyProfile>();
    for (const profile of config?.profiles || []) {
        if (profile && typeof profile.id === 'string') {
            profilesById.set(profile.id, profile);
        }
    }

    const hostEntries = new Map<string, HostRoutingEntry[]>();
    const allProviders = [...providers];
    const seenIds = new Set(allProviders.map(p => p.id));
    const bindings = config.providerBindings;
    for (const id of standalone ? Object.keys(bindings) : []) {
        const boundProviderId = id === 'deepseek' ? 'deepseek-official' : id;
        if (!seenIds.has(id) && !seenIds.has(boundProviderId) && bindings[id]) {
            const hosts = resolveProviderHosts(boundProviderId);
            if (hosts.length > 0) {
                allProviders.push({
                    id: boundProviderId,
                    name: BUILTIN_PROVIDER_ENDPOINTS[boundProviderId]?.name || boundProviderId,
                    hosts
                });
                seenIds.add(boundProviderId);
            }
        }
    }

    for (const provider of allProviders) {
        // Hub помечает свои запросы: его привязка не должна становиться правилом для всего домена.
        if (provider.id === 'openai-hub') continue;
        const legacy =
            standalone && provider.id === 'deepseek-official' && !seenIds.has('deepseek') && !Object.hasOwn(bindings, provider.id);
        const rawProfileId = bindings[provider.bindingId ?? (legacy ? 'deepseek' : provider.id)] ?? null;
        const validProfile = rawProfileId && profilesById.has(rawProfileId) ? (profilesById.get(rawProfileId) ?? null) : null;
        const effectiveProfileId = validProfile ? validProfile.id : null;
        const effectiveProfileName = validProfile ? validProfile.name : 'Direct';
        const settingsSignature = profileSettingsSignature(validProfile);

        for (const rawHost of provider.hosts || []) {
            const host = rawHost.toLowerCase();
            const currentList = hostEntries.get(host) ?? [];
            currentList.push({
                providerId: provider.id,
                providerName: provider.name || provider.id,
                profileId: effectiveProfileId,
                profileName: effectiveProfileName,
                settingsSignature
            });
            hostEntries.set(host, currentList);
        }
    }

    const hostToProfile = new Map<string, ProxyProfile>();
    const routes: Record<string, string> = {};
    const conflicts: HostConflict[] = [];

    for (const [host, entries] of hostEntries.entries()) {
        const distinctSettings = new Set(entries.map(e => e.settingsSignature));
        const firstActive = entries.find(e => e.profileId !== null);

        if (firstActive?.profileId) {
            const profile = profilesById.get(firstActive.profileId);
            if (profile) {
                hostToProfile.set(host, profile);
                routes[host] = profile.id;
            }
        }

        if (entries.length > 1 && distinctSettings.size > 1 && firstActive?.profileId) {
            conflicts.push({
                host,
                providers: entries.map(({ providerId, providerName, profileId, profileName }) => ({
                    providerId,
                    providerName,
                    profileId,
                    profileName
                })),
                appliedProfileId: firstActive.profileId,
                appliedProfileName: firstActive.profileName
            });
        }
    }

    return {
        hostToProfile,
        routes,
        conflicts
    };
}
