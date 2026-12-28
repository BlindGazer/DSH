import { useState } from 'react';
import type { CopyKey } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorktreeInspection } from '../../../../shared/models/Worktree.ts';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { deleteWorktree } from '../../../worktreeApi.ts';
import { getWorktreeErrorKey, worktreeErrorKeys } from '../worktreeError.ts';

export type WorktreeDeleted = (warnings: readonly CopyKey[], path: string) => void;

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
        try {
            const warnings = await deleteWorktree(workspaceId, {
                targetToken: repository.targetToken,
                worktreePath: checkout.path,
                expectedBranch: checkout.branch,
                deleteBranch: canUseBranch && branch,
                ...(merge ? { mergeInto } : {})
            });
            onDeleted(
                warnings.map(code => worktreeErrorKeys[code]),
                checkout.path
            );
        } catch (failure) {
            const key = getWorktreeErrorKey(failure instanceof Error ? failure : undefined, 'worktreeDeleteFailed');
            console.error(`[workspace-manager] ${key}`);
            workspaceNotice('error', 'worktreeDelete', key, checkout.path);
        } finally {
            setBusy(false);
        }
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
