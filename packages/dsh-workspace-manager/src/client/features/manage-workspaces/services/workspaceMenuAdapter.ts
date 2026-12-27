import type { WorkspaceManagerClientContext } from '../../../models/WorkspaceManagerClientContext.ts';
import type { PermissionsRequest } from '../models/PermissionsRequest.ts';
import type { SnapshotStore } from './snapshotStore.ts';
import { getWorkspaceDisplayTitle } from './workspaceLabels.ts';

export const permissionsId = '@kalex/dsh-workspace-manager.permissions';

export function installWorkspaceMenu(
    context: Pick<WorkspaceManagerClientContext, 'workspaces' | 'contextMenus' | 'locale' | 'remoteAccess'>,
    label: () => string,
    request: SnapshotStore<PermissionsRequest | undefined>
) {
    const access = (id: string) => context.remoteAccess.source('workspace', id, 'workspace/rename');
    return context.remoteAccess.whenAccess('workspace/updateEnvironment', () => {
        let active = true;
        const unregister = context.contextMenus.register({
            id: permissionsId,
            target: 'workspace',
            // В DSH 0.4 штатный workspace.edit имеет порядок 100, действия Git начинаются с 150.
            order: 101,
            observe: ({ workspaceId }) => [context.locale, access(workspaceId)],
            resolve: ({ workspaceId }) => {
                const permission = access(workspaceId);
                if (!active || !permission.getSnapshot()) return [];
                const run = () => {
                    if (!active || !permission.getSnapshot() || request.getSnapshot()) return;
                    const item = context.workspaces.list.getSnapshot().items.find(row => row.workspaceId === workspaceId);
                    if (item) request.set({ workspaceId, displayTitle: getWorkspaceDisplayTitle(item), access: permission });
                };
                return [{ id: 'permissions', label: label(), icon: { key: permissionsId }, run }];
            }
        });
        return () => {
            active = false;
            request.set(undefined);
            unregister();
        };
    });
}
