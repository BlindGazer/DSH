import type { CopyKey } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorktreeErrorCode } from '../../../shared/models/Worktree.ts';
import { createWorkspaceErrorResolver } from '../../workspaceErrorKey.ts';

export const worktreeErrorKeys = {
    accessDenied: 'worktreeAccessDenied',
    gitMissing: 'worktreeGitMissing',
    notRepository: 'worktreeNotRepository',
    noCommits: 'worktreeNoCommits',
    invalidBranch: 'worktreeInvalidBranch',
    sourceMissing: 'worktreeSourceMissing',
    branchExists: 'worktreeBranchExists',
    branchMissing: 'worktreeBranchMissing',
    branchOccupied: 'worktreeBranchOccupied',
    invalidFolder: 'worktreeInvalidFolder',
    invalidBasePath: 'worktreeInvalidBasePath',
    pathExists: 'worktreePathExists',
    ignoreFailed: 'worktreeIgnoreFailed',
    readOnly: 'worktreeReadOnly',
    worktreeMissing: 'worktreeMissing',
    gitFailed: 'worktreeGitFailed',
    primaryWorktree: 'worktreeDeleteFailed',
    worktreeChanged: 'worktreeChanged',
    ownershipConflict: 'worktreeOwnershipConflict',
    worktreeDirty: 'worktreeDirty',
    worktreeLocked: 'worktreeLocked',
    mergeTargetInvalid: 'worktreeMergeTargetInvalid',
    mergeTargetDirty: 'worktreeMergeTargetDirty',
    mergeConflict: 'worktreeMergeConflict',
    mergeFailed: 'worktreeMergeFailed',
    branchNotMerged: 'worktreeBranchNotMerged',
    worktreeRemoveFailed: 'worktreeRemoveFailed',
    branchDeleteFailed: 'worktreeBranchDeleteFailed',
    workspaceDeleteFailed: 'worktreeWorkspaceDeleteFailed',
    mergeCleanupFailed: 'worktreeMergeCleanupFailed'
} as const satisfies Record<WorktreeErrorCode, CopyKey>;

export const getWorktreeErrorKey = createWorkspaceErrorResolver(worktreeErrorKeys);

export function shouldRefreshWorktree(key: CopyKey): boolean {
    return (
        key === 'worktreeSourceMissing' || key === 'worktreeBranchMissing' || key === 'worktreeBranchOccupied' || key === 'worktreeMissing'
    );
}
