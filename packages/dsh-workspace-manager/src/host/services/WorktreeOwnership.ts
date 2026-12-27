import { lstatSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace';
import { isSubPath, isWithinCanonicalPath } from './pathUtils.ts';
import { WorktreeError } from './WorktreeService.ts';

export interface WorktreeOwnership {
    readonly ownerId?: WorkspaceId;
    readonly revision?: string;
}

// После Git каталог уже не существует. Сверяем сохраненные ресурсы, а не ищем нового владельца по realpath.
export function inspectOwnership(
    registry: Context['workspaceRegistry'],
    sourceId: WorkspaceId,
    path: string
): WorktreeOwnership | undefined {
    try {
        let owner: WorktreeOwnership | undefined;
        for (const workspace of registry.list()) {
            const id = workspace.defaultEnvironmentId;
            const environment = registry.environments.get(id);
            if (!environment?.resources.length || registry.environments.mainDirectory(id) !== environment.resources[0].path)
                return undefined;
            for (const [index, resource] of environment.resources.entries()) {
                if (resource.kind !== 'dir' || !isAbsolute(resource.path)) return undefined;
                if (!isWithinCanonicalPath(resource.path, path) && !isSubPath(resource.path, path)) continue;
                // Удаление затронет и вложенные папки. Дополнительный ресурс не дает права удалить все пространство.
                if (index !== 0 || resource.path !== path || workspace.id === sourceId || owner) return undefined;
                const confirmed = registry.get(workspace.id);
                if (confirmed?.id !== workspace.id || confirmed.defaultEnvironmentId !== id) return undefined;
                owner = { ownerId: workspace.id, revision: JSON.stringify([id, environment.updatedAt, environment.resources]) };
            }
        }
        // Пустой результат проверки отличается от невозможности ее выполнить.
        return owner ?? {};
    } catch {
        return undefined;
    }
}

export async function confirmOwnership(
    registry: Context['workspaceRegistry'],
    sourceId: WorkspaceId,
    path: string,
    inspected: WorktreeOwnership | undefined
) {
    if (!inspected) throw new WorktreeError('ownershipConflict');
    const { ownerId, revision } = inspected;
    const matches = await registry.findByMainDirectory(path).catch(error => {
        throw new WorktreeError('ownershipConflict', { cause: error });
    });
    if (matches.length !== (ownerId ? 1 : 0) || matches[0]?.id !== ownerId) throw new WorktreeError('ownershipConflict');

    const verify = () => {
        const current = inspectOwnership(registry, sourceId, path);
        if (!current || current.ownerId !== ownerId || current.revision !== revision) throw new WorktreeError('ownershipConflict');
    };
    verify();
    return {
        ownerId,
        verify,
        async unregister() {
            verify();
            if (!ownerId) return;
            if (lstatSync(path, { throwIfNoEntry: false }) || !(await registry.delete(ownerId)))
                throw new WorktreeError('workspaceDeleteFailed');
        }
    };
}
