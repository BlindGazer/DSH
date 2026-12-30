import { useState } from 'react';
import type { WorktreeCheckout, WorktreeDeletionWarning, WorktreeInspection } from '../../../../shared/models/Worktree.ts';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { deleteWorktree } from '../../../worktreeApi.ts';
import { getWorktreeErrorKey } from '../worktreeError.ts';

export type WorktreeDeleted = (warnings: readonly WorktreeDeletionWarning[], checkout: WorktreeCheckout) => void;

export function useDeleteWorktree(workspaceId: string, repository: WorktreeInspection, onDeleted: WorktreeDeleted) {
    const checkouts = repository.isLinkedWorktree ? [] : (repository.deletableCheckouts ?? []);
    const [path, setPath] = useState('');
    const checkout = checkouts.find(item => item.path === path);
    const [folder, setFolder] = useState(true);
    const [branch, setBranch] = useState(false);
    const [merge, setMerge] = useState(false);
    const branches = repository.branches.filter(item => item !== checkout?.branch);
    const [mergeChoice, setMergeInto] = useState<string>();
    const mergeInto = mergeChoice ?? branches.find(item => item === 'main') ?? branches.find(item => item === 'master') ?? '';
    const [busy, setBusy] = useState(false);
    const canUseBranch = typeof checkout?.branch === 'string' && folder && !busy;
    const canSubmit = checkout !== undefined && folder && (!merge || (canUseBranch && branches.includes(mergeInto))) && !busy;

    function selectCheckout(value: string) {
        setPath(value);
        setFolder(true);
        setBranch(false);
        setMerge(false);
        setMergeInto(undefined);
    }

    async function submit() {
        if (!canSubmit || !checkout) return;
        setBusy(true);
        let warnings: readonly WorktreeDeletionWarning[];
        try {
            warnings = await deleteWorktree(workspaceId, {
                targetToken: repository.targetToken,
                worktreePath: checkout.path,
                expectedBranch: checkout.branch,
                deleteBranch: canUseBranch && branch,
                ...(merge ? { mergeInto } : {})
            });
        } catch (failure) {
            const key = getWorktreeErrorKey(failure instanceof Error ? failure : undefined, 'worktreeDeleteFailed');
            console.error(`[workspace-manager] ${key}`);
            if (key === 'worktreeDirty' || key === 'worktreeAccessDenied') {
                const message = key === 'worktreeDirty' ? 'worktreeLocalChanges' : 'worktreeDeleteDenied';
                workspaceNotice('error', message, { target: checkout.branch ?? checkout.path, path: checkout.path });
            } else workspaceNotice('error', key, { path: checkout.path });
            return;
        } finally {
            setBusy(false);
        }
        onDeleted(warnings, checkout);
    }

    return {
        checkouts,
        checkout,
        selectCheckout,
        canUseBranch,
        folder,
        setFolder,
        branch,
        setBranch,
        merge,
        setMerge,
        branches,
        mergeInto,
        setMergeInto,
        busy,
        canSubmit,
        submit
    };
}
