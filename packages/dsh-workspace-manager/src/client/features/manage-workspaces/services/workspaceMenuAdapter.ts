import type { WorkspaceManagerClientContext } from '../../../models/WorkspaceManagerClientContext.ts';
import type { WorkspaceEditTarget } from '../models/WorkspaceEditTarget.ts';
import { getWorkspaceDisplayTitle } from './workspaceLabels.ts';

export function installWorkspaceMenu(
    context: Pick<WorkspaceManagerClientContext, 'workspaces' | 'contextMenus' | 'locale' | 'remoteAccess'>,
    label: () => string,
    open: (target: WorkspaceEditTarget) => void
) {
    const access = (id: string) => context.remoteAccess.source('workspace', id, 'workspace/rename');
    const openEdit = (workspaceId: string) => {
        if (!access(workspaceId).getSnapshot()) return;
        const item = context.workspaces.list.getSnapshot().items.find(row => row.workspaceId === workspaceId);
        if (item) open({ workspaceId, path: item.path, displayTitle: getWorkspaceDisplayTitle(item) });
    };
    const register = () =>
        context.contextMenus.register({
            id: '@kalex/dsh-workspace-manager.edit',
            target: 'workspace',
            order: 110,
            observe: ({ workspaceId }) => [context.locale, access(workspaceId)],
            resolve: ({ workspaceId }) =>
                access(workspaceId).getSnapshot()
                    ? [{ id: 'edit', label: label(), icon: { key: 'workspace.rename' }, run: () => openEdit(workspaceId) }]
                    : []
        });
    return { register, openEdit };
}
