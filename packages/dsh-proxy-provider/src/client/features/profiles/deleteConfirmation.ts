import type { ProxyStateSnapshot } from '../../../shared/models/ProxyModels.ts';

export interface DeleteConfirmation {
    readonly profileId: string;
    readonly name: string;
    readonly bindingIds: readonly string[];
    readonly affectedProviders: readonly string[];
    readonly identity: string;
}

export function deleteConfirmation({ config, providers }: ProxyStateSnapshot, profileId: string): DeleteConfirmation | null {
    const profile = config.profiles.find(p => p.id === profileId);
    if (!profile) return null;
    const bindingIds = Object.keys(config.providerBindings).filter(key => config.providerBindings[key] === profileId);
    const affected = bindingIds.flatMap(key => {
        const linked = providers.filter(p => (p.bindingId ?? p.id) === key);
        return linked.length ? linked.map(p => [key, p.id, p.name] as const) : [[key, key, key] as const];
    });
    return {
        profileId,
        name: profile.name,
        bindingIds,
        affectedProviders: affected.map(([, , name]) => name),
        // Имена могут совпадать, а одна привязка может затрагивать несколько провайдеров.
        identity: JSON.stringify([profileId, profile.name, affected])
    };
}
