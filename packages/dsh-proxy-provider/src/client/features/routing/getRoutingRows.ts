import type { DiscoveredProvider, SanitizedProxyProfile } from '../../../shared/models/ProxyModels.ts';

interface RoutingRow {
    readonly provider: DiscoveredProvider;
    readonly boundId: string;
}

export function getRoutingRows(
    providers: readonly DiscoveredProvider[],
    profiles: readonly SanitizedProxyProfile[],
    bindings: Readonly<Record<string, string | null>>,
    search: string,
    routableProviders?: ReadonlySet<string> | null
): RoutingRow[] {
    const query = search.trim().toLowerCase();
    const profileIds = new Set(profiles.map(profile => profile.id));
    const proxied: RoutingRow[] = [];
    const direct: RoutingRow[] = [];

    for (const provider of providers) {
        if (!query && routableProviders && !routableProviders.has(provider.id)) continue;
        if (
            query &&
            !provider.name.toLowerCase().includes(query) &&
            !provider.id.toLowerCase().includes(query) &&
            !provider.hosts.some(host => host.toLowerCase().includes(query))
        )
            continue;

        const boundId = bindings[provider.bindingId ?? provider.id];
        if (boundId && profileIds.has(boundId)) proxied.push({ provider, boundId });
        else direct.push({ provider, boundId: '' });
    }
    return proxied.concat(direct);
}
