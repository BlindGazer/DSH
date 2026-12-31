import type { PermissionFolder, WorkspacePermissions } from '../../../../shared/models/WorkspacePermissions.ts';
import { type GlobalConfig, workspaceSettings } from '../../../../shared/models/WorkspaceSettings.ts';
import { RejectedSetting } from './RejectedSetting.ts';
import { createSnapshotStore } from './snapshotStore.ts';

export type { GlobalConfig } from '../../../../shared/models/WorkspaceSettings.ts';

type PermissionChange =
    | { readonly revision: string; readonly folders: readonly Pick<PermissionFolder, 'path' | 'readOnly'>[] }
    | { readonly revision: string; readonly confirmRoot: string };

function reflectsChange(permissions: WorkspacePermissions, change: PermissionChange): boolean {
    if ('confirmRoot' in change) return !permissions.conflicts.includes(change.confirmRoot);
    const saved = new Map(permissions.folders.filter(folder => !folder.primary).map(folder => [folder.path, folder.readOnly]));
    return (
        !permissions.conflicts.length &&
        saved.size === change.folders.length &&
        change.folders.every(folder => saved.get(folder.path) === folder.readOnly)
    );
}

async function request<T>(
    action: 'config' | 'permissions',
    body?: GlobalConfig | { vscodeEnabled: boolean } | { workspaceId: string },
    signal?: AbortSignal
): Promise<T> {
    const method = body === undefined ? 'GET' : 'POST';
    let status: number | undefined;
    let failure = 'request failed';
    try {
        const response = await fetch(new URL(`api/dsh-workspace-manager/${action}`, document.baseURI), {
            method,
            headers: { 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            ...(signal === undefined ? {} : { signal })
        });
        status = response.status;
        failure = 'expected a JSON response';
        if (!response.headers.get('content-type')?.includes('application/json')) {
            throw new Error(`Addir API: HTTP ${status}`);
        }
        failure = 'invalid JSON response';
        const result = (await response.json()) as T & { ok?: boolean; field?: string };
        if (typeof result !== 'object' || result === null || typeof result.ok !== 'boolean') {
            throw new Error(`Invalid ${action} response`);
        }
        failure = 'server rejected the request';
        if (status === 400 && action === 'config' && body && !result.ok) {
            const field = workspaceSettings.find(key => key === result.field && Object.hasOwn(body, key));
            if (field) throw new RejectedSetting(field);
        }
        if (!response.ok || !result.ok) throw new Error(`HTTP ${status}`);
        return result;
    } catch (error) {
        if (!signal?.aborted && !(error instanceof RejectedSetting)) {
            console.error(`[workspace-manager] ${method} ${action}: ${failure}`, { status });
        }
        throw error;
    }
}

export async function fetchWorkspacePermissions(
    workspaceId: string,
    signal: AbortSignal,
    change?: PermissionChange
): Promise<WorkspacePermissions> {
    const { permissions } = await request<{ permissions: WorkspacePermissions }>('permissions', { workspaceId, ...change }, signal);
    if (
        permissions?.workspaceId !== workspaceId ||
        typeof permissions.revision !== 'string' ||
        !permissions.revision ||
        typeof permissions.enforceReadOnly !== 'boolean' ||
        !Array.isArray(permissions.conflicts) ||
        !permissions.conflicts.every(path => typeof path === 'string' && path.length > 0) ||
        new Set(permissions.conflicts).size !== permissions.conflicts.length ||
        !Array.isArray(permissions.folders) ||
        !permissions.folders.every(
            folder =>
                typeof folder?.path === 'string' &&
                folder.path.length > 0 &&
                typeof folder.primary === 'boolean' &&
                typeof folder.readOnly === 'boolean'
        ) ||
        permissions.folders.filter(folder => folder.primary).length !== 1 ||
        new Set(permissions.folders.map(folder => folder.path)).size !== permissions.folders.length ||
        (change && !reflectsChange(permissions, change))
    ) {
        if (!signal.aborted) console.error('[workspace-manager] POST permissions: invalid permissions payload');
        throw new Error('Invalid permissions payload');
    }
    return permissions;
}
export const vscodeEnabled = createSnapshotStore(true);
let vscodeRevision = 0;

export async function fetchGlobalConfig(signal?: AbortSignal): Promise<GlobalConfig> {
    const revision = vscodeRevision;
    const { config } = await request<{ config: GlobalConfig & { vscodeEnabled?: boolean } }>('config', undefined, signal);
    if (
        typeof config !== 'object' ||
        config === null ||
        typeof config.enableTools !== 'boolean' ||
        typeof config.enableContextInjection !== 'boolean' ||
        typeof config.enforceReadOnly !== 'boolean' ||
        (config.vscodeEnabled !== undefined && typeof config.vscodeEnabled !== 'boolean')
    ) {
        if (!signal?.aborted) console.error('[workspace-manager] GET config: invalid configuration payload');
        throw new Error('Invalid configuration payload');
    }
    if (!signal?.aborted && revision === vscodeRevision) vscodeEnabled.set(config.vscodeEnabled !== false);
    const { enableTools, enableContextInjection, enforceReadOnly } = config;
    return { enableTools, enableContextInjection, enforceReadOnly };
}
export async function saveGlobalConfig(config: GlobalConfig): Promise<void> {
    await request('config', config);
}
export async function saveVscodeEnabled(enabled: boolean): Promise<void> {
    await request('config', { vscodeEnabled: enabled });
    vscodeRevision += 1;
    vscodeEnabled.set(enabled);
}
