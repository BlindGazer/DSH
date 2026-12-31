import { Button, Checkbox, Spinner, ThemedSelect } from '@kalex/dsh-core';
import { useId } from 'react';
import type { Translate } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorktreeInspection } from '../../../shared/models/Worktree.ts';
import { useWorkspaceDialogFocus } from '../hooks/useWorkspaceDialogFocus.ts';
import type { WorkspaceEditTarget } from '../manage-workspaces/models/WorkspaceEditTarget.ts';
import { WorkspaceDialog } from '../WorkspaceDialog.tsx';
import { useDeleteWorktree, type WorktreeDeleted } from './hooks/useDeleteWorktree.ts';
import styles from './WorktreeModal.module.scss';

export interface DeleteWorktreeModalProps {
    readonly target: WorkspaceEditTarget;
    readonly repository: WorktreeInspection;
    readonly t: Translate;
    readonly onClose: () => void;
    readonly onDeleted: WorktreeDeleted;
}

export function DeleteWorktreeModal({ target, repository, t, onClose, onDeleted }: DeleteWorktreeModalProps) {
    const dialog = useDeleteWorktree(target.workspaceId, repository, onDeleted);
    const form = useWorkspaceDialogFocus(dialog.busy);
    const id = useId();
    const close = () => {
        if (!dialog.busy) onClose();
    };

    return (
        <WorkspaceDialog
            open
            closeDisabled={dialog.busy}
            title={t('worktreeDelete')}
            closeLabel={t('close')}
            onClose={close}
            footer={
                <div className={styles.footer}>
                    <Button disabled={dialog.busy} onClick={close}>
                        {t('cancel')}
                    </Button>
                    <Button variant="danger" disabled={!dialog.canSubmit} onClick={() => void dialog.submit()}>
                        {dialog.busy ? <Spinner /> : null}
                        {t('worktreeDeleteAction')}
                    </Button>
                </div>
            }>
            <div ref={form} className={styles.form}>
                <div className={styles.field}>
                    <label htmlFor={`${id}-checkout`}>{t('worktreeCheckout')}</label>
                    <ThemedSelect
                        fullWidth
                        id={`${id}-checkout`}
                        triggerClassName={styles.selection ?? ''}
                        optionClassName={styles.option ?? ''}
                        value={dialog.checkout?.path ?? ''}
                        options={[
                            { value: '', label: t('worktreeSelectCheckout'), disabled: true },
                            ...dialog.checkouts.map(({ path, branch }) => ({
                                value: path,
                                label: `${branch ?? t('worktreeDetached')} (${path})`
                            }))
                        ]}
                        disabled={dialog.busy || !dialog.checkouts.length}
                        onChange={dialog.selectCheckout}
                    />
                </div>
                <label htmlFor={`${id}-folder`}>
                    <Checkbox
                        id={`${id}-folder`}
                        checked={dialog.folder}
                        disabled={dialog.busy || !dialog.checkout}
                        onChange={checked => {
                            dialog.setFolder(checked);
                            if (!checked) {
                                dialog.setBranch(false);
                                dialog.setMerge(false);
                            }
                        }}
                    />{' '}
                    {t('worktreeDeleteFolder')}
                </label>
                <label htmlFor={`${id}-branch`}>
                    <Checkbox id={`${id}-branch`} checked={dialog.branch} disabled={!dialog.canUseBranch} onChange={dialog.setBranch} />{' '}
                    {t('worktreeDeleteBranch')}
                </label>
                <label htmlFor={`${id}-merge`}>
                    <Checkbox
                        id={`${id}-merge`}
                        checked={dialog.merge}
                        disabled={!dialog.canUseBranch || !dialog.branches.length}
                        onChange={dialog.setMerge}
                    />{' '}
                    {t('worktreeMergeFirst')}
                </label>
                {dialog.merge ? (
                    <div className={styles.field}>
                        <label htmlFor={id}>{t('worktreeMergeInto')}</label>
                        <ThemedSelect
                            fullWidth
                            id={id}
                            triggerClassName={styles.selection ?? ''}
                            optionClassName={styles.option ?? ''}
                            value={dialog.mergeInto}
                            options={[
                                { value: '', label: t('worktreeSelectBranch'), disabled: true },
                                ...dialog.branches.map(value => ({ value, label: value }))
                            ]}
                            disabled={dialog.busy}
                            onChange={dialog.setMergeInto}
                        />
                    </div>
                ) : null}
            </div>
        </WorkspaceDialog>
    );
}
