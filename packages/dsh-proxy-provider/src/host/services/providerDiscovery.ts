import { BUILTIN_PROVIDER_ENDPOINTS } from '../../shared/constants/endpoints.ts';
import type { DiscoveredProvider } from '../../shared/models/ProxyModels.ts';
import { resolveProviderHosts } from '../../shared/utils/hostUtils.ts';

export const DEFAULT_PROVIDER_IDS = ['deepseek-account', 'deepseek-official', 'google'] as const;

export interface ProviderInfoCandidate {
    readonly name?: string;
    readonly baseUrl?: string;
    readonly custom?: boolean;
    readonly settingsNs?: string;
}

interface DirectoryEntry {
    readonly provider: string;
    readonly displayName: string;
    readonly settingsNs: string;
    readonly settingsPath: readonly string[];
    readonly defaultBaseURL?: string;
    readonly declared?: boolean;
}

interface ProviderDirectory {
    listConfigurableProviders(): readonly DirectoryEntry[];
    listProviders(): readonly { readonly id: string; readonly name: string }[];
}

interface SettingsDirectory {
    describe(options: { readonly redactSecrets: true }): readonly { readonly ns: string; readonly value: object }[];
}

export interface HostDiscoveryContext {
    get?(serviceName: 'llm'): ProviderDirectory | undefined;
    get?(serviceName: 'settings'): SettingsDirectory | undefined;
    readonly llm?: ProviderDirectory;
    readonly settings?: SettingsDirectory;
}

// Пустой путь указывает на отдельную запись провайдера, а не на общий словарь Pi.
function configuredEndpoint(value: object | undefined, path: readonly string[]): string | undefined {
    let node = value;
    for (const part of path) {
        if (!node || !Object.hasOwn(node, part)) return undefined;
        const child: object | undefined = Reflect.get(node, part);
        if (!child || typeof child !== 'object') return undefined;
        node = child;
    }
    return node && 'baseURL' in node && typeof node.baseURL === 'string' ? node.baseURL.trim() : undefined;
}

/** Список DSH определяет маршруты, а настройки только уточняют адреса этих маршрутов. */
export function discoverProviders(
    ctx?: HostDiscoveryContext | null,
    extraProviders: Record<string, ProviderInfoCandidate> = {}
): DiscoveredProvider[] {
    const llm = ctx?.get ? ctx.get('llm') : ctx?.llm;
    const byId = new Map<string, DiscoveredProvider>();
    function add(id: string, info: ProviderInfoCandidate): void {
        const builtin = Object.hasOwn(BUILTIN_PROVIDER_ENDPOINTS, id) ? BUILTIN_PROVIDER_ENDPOINTS[id] : undefined;
        byId.set(id, {
            id,
            name: info.name || builtin?.name || id,
            custom: info.custom ?? !builtin,
            // Клиенту нужны только хосты с портами, без параметров и учетных данных URL.
            hosts: resolveProviderHosts(id, info.baseUrl),
            settingsNs: info.settingsNs ?? builtin?.settingsNs ?? ''
        });
    }
    if (llm) {
        const settings = ctx?.get ? ctx.get('settings') : ctx?.settings;
        const documents = new Map(settings?.describe({ redactSecrets: true }).map(row => [row.ns, row.value]));
        for (const entry of llm.listConfigurableProviders()) {
            const endpoint = configuredEndpoint(documents.get(entry.settingsNs), entry.settingsPath) || entry.defaultBaseURL;
            add(entry.provider, {
                name: entry.displayName,
                custom: Boolean(entry.declared),
                settingsNs: entry.settingsNs,
                ...(endpoint ? { baseUrl: endpoint } : {})
            });
        }
        for (const { id, name } of llm.listProviders()) {
            if (!byId.has(id)) add(id, { name, settingsNs: '' });
        }
    } else {
        for (const id of DEFAULT_PROVIDER_IDS) add(id, {});
    }
    for (const [id, info] of Object.entries(extraProviders)) add(id, info);
    return [...byId.values()];
}
