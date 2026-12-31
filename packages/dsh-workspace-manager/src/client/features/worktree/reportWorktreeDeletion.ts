import type { WorktreeCheckout, WorktreeDeletionWarning } from '../../../shared/models/Worktree.ts';
import { workspaceNotice } from '../../workspaceNotice.ts';
import { worktreeErrorKeys } from './worktreeError.ts';

export function reportWorktreeDeletion(warnings: readonly WorktreeDeletionWarning[], { branch, path }: WorktreeCheckout) {
    const remaining = new Set(warnings);
    const keptBranch = branch !== null && remaining.has('branchDeleteFailed');
    if (keptBranch) remaining.delete('branchDeleteFailed');
    const summary = keptBranch ? 'worktreeBranchRemains' : 'worktreeFolderRemoved';
    const details = Array.from(remaining, code => worktreeErrorKeys[code]);
    // Одинаковые имена веток в разных репозиториях различаем по пути выбранного дерева.
    workspaceNotice(warnings.length ? 'warning' : 'success', [summary, ...details], { target: branch ?? path, path });
}
