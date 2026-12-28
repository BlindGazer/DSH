import { Button, Modal, RadioCardGroup, Spinner, TextField, ThemedSelect, useEffectiveTheme } from '@kalex/dsh-core';
import { useId } from 'react';
import type { Translate } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorktreeInspection, WorktreeSelection } from '../../../shared/models/Worktree.ts';
import { useWorkspaceDialogFocus } from '../hooks/useWorkspaceDialogFocus.ts';
import type { WorkspaceEditTarget } from '../manage-workspaces/models/WorkspaceEditTarget.ts';
import dialogStyles from '../WorkspaceDialog.module.scss';
import { useWorktreeDialog } from './hooks/useWorktreeDialog.ts';
import styles from './WorktreeModal.module.scss';
import { WorktreeSummary } from './WorktreeSummary.tsx';

export interface WorktreeModalProps {
    readonly target: WorkspaceEditTarget;
    readonly t: Translate;
    readonly onClose: () => void;
    readonly inspect: (signal: AbortSignal) => Promise<WorktreeInspection>;
    readonly prepare: (selection: WorktreeSelection, targetToken: string) => Promise<string>;
    readonly openSession: (path: string) => Promise<void>;
    readonly pick: () => Promise<string | undefined>;
}

export function WorktreeModal({ target, t, ...actions }: WorktreeModalProps) {
    const dialog = useWorktreeDialog(actions);
    const theme = useEffectiveTheme();
    const id = useId();
    const selectId = `${id}-selection`;
    const branchNameId = `${id}-name`;
    const basePathId = `${id}-base`;
    const folderNameId = `${id}-folder`;
    const locked = dialog.action !== undefined || dialog.loading;
    const error = dialog.loadError ?? dialog.actionError;
    const form = useWorkspaceDialogFocus(locked, Boolean(error));
    const prepared = dialog.preparedPath !== undefined;
    const branchOptions =
        dialog.mode === 'new'
            ? dialog.sourceOptions.map(({ value, name, remote }) => ({
                  value,
                  label: remote ? `${name} (${t('worktreeRemoteBranch')})` : name
              }))
            : dialog.existingOptions.map(option => ({
                  value: option.value,
                  label: option.originBranch !== undefined ? `${option.originBranch} (${t('worktreeCreateLocalBranch')})` : option.branch
              }));
    const checkoutOptions = dialog.checkouts.map(item => ({
        value: item.path,
        label: `${item.branch ?? t('worktreeDetached')} (${item.path})`
    }));
    const primaryLabel = t(prepared ? 'worktreeRetryOpen' : dialog.mode === 'open' ? 'worktreeOpenAction' : 'worktreeCreate');
    return (
        <div className="dsh-core-root" data-theme={theme}>
            <Modal
                open={dialog.action !== 'pick'}
                initialFocus="dialog"
                closeDisabled={dialog.action !== undefined}
                aria-label={t('worktreeTitle')}
                title={t('worktreeTitle')}
                closeLabel={t('close')}
                onClose={dialog.close}
                cardClassName={`${styles.dialog} ${styles.creationDialog} ${dialogStyles.dialog}`}
                headerClassName={dialogStyles.header}
                bodyClassName={styles.creationBody}
                footerClassName={dialogStyles.actions}
                footer={
                    <div className={styles.footer}>
                        <Button disabled={dialog.action !== undefined} onClick={dialog.close}>
                            {t('cancel')}
                        </Button>
                        {dialog.loadError ? (
                            <Button variant="primary" onClick={dialog.reload}>
                                {t('retry')}
                            </Button>
                        ) : (
                            <Button variant="primary" disabled={!dialog.canSubmit} onClick={() => void dialog.submit()}>
                                {dialog.action === 'submit' ? <Spinner /> : null}
                                {primaryLabel}
                            </Button>
                        )}
                    </div>
                }>
                <div ref={form} className={styles.form}>
                    <WorktreeSummary
                        title={target.displayTitle}
                        path={target.path}
                        branch={dialog.loading ? undefined : dialog.repository?.currentBranch}
                        t={t}
                    />
                    {dialog.loading ? (
                        <p>
                            <Spinner /> {t('loading')}
                        </p>
                    ) : null}
                    {prepared ? (
                        <dl>
                            <div>
                                <dt>{t('worktreePreparedPath')}</dt>
                                <dd>{dialog.preparedPath}</dd>
                            </div>
                        </dl>
                    ) : dialog.repository ? (
                        <>
                            <RadioCardGroup
                                name={id}
                                layout="vertical"
                                label={t('worktreeMode')}
                                value={dialog.mode}
                                onChange={dialog.setMode}
                                disabled={locked}
                                options={[
                                    {
                                        value: 'new',
                                        label: t('worktreeNew'),
                                        description: t('worktreeNewDescription'),
                                        shortDescription: t('worktreeNewShort')
                                    },
                                    {
                                        value: 'existing',
                                        label: t('worktreeExisting'),
                                        description: t('worktreeExistingDescription'),
                                        shortDescription: t('worktreeExistingShort')
                                    },
                                    {
                                        value: 'open',
                                        label: t('worktreeOpen'),
                                        description: t('worktreeOpenDescription'),
                                        shortDescription: t('worktreeOpenShort')
                                    }
                                ]}
                            />
                            {dialog.mode === 'open' ? (
                                <div className={styles.field}>
                                    {checkoutOptions.length ? (
                                        <>
                                            <label htmlFor={selectId}>{t('worktreeOpenDirectory')}</label>
                                            <ThemedSelect
                                                fullWidth
                                                id={selectId}
                                                triggerClassName={styles.selection ?? ''}
                                                optionClassName={styles.option ?? ''}
                                                value={dialog.checkout}
                                                search={{
                                                    placeholder: t('worktreeSearchCheckout'),
                                                    emptyText: t('worktreeNoCheckoutMatches')
                                                }}
                                                options={[
                                                    { value: '', label: t('worktreeSelectCheckout'), disabled: true },
                                                    ...checkoutOptions
                                                ]}
                                                onChange={dialog.setCheckout}
                                                disabled={locked}
                                            />
                                        </>
                                    ) : (
                                        <p>{t('worktreeNoCheckouts')}</p>
                                    )}
                                </div>
                            ) : (
                                <>
                                    <div className={dialog.mode === 'new' ? styles.branchFields : undefined}>
                                        <div className={styles.field}>
                                            {branchOptions.length ? (
                                                <>
                                                    <label htmlFor={selectId}>
                                                        {t(dialog.mode === 'new' ? 'worktreeSourceBranch' : 'worktreeFreeBranch')}
                                                    </label>
                                                    <ThemedSelect
                                                        key={dialog.mode}
                                                        fullWidth
                                                        id={selectId}
                                                        triggerClassName={styles.selection ?? ''}
                                                        optionClassName={styles.option ?? ''}
                                                        value={dialog.mode === 'new' ? dialog.sourceBranch : dialog.branch}
                                                        search={{
                                                            placeholder: t('worktreeSearchBranch'),
                                                            emptyText: t('worktreeNoBranchMatches')
                                                        }}
                                                        options={[
                                                            { value: '', label: t('worktreeSelectBranch'), disabled: true },
                                                            ...branchOptions
                                                        ]}
                                                        onChange={dialog.mode === 'new' ? dialog.setSourceBranch : dialog.setBranch}
                                                        disabled={locked}
                                                    />
                                                </>
                                            ) : (
                                                <p>{t(dialog.mode === 'new' ? 'worktreeNoBranches' : 'worktreeNoFreeBranches')}</p>
                                            )}
                                        </div>
                                        {dialog.mode === 'new' ? (
                                            <div className={styles.field}>
                                                <label htmlFor={branchNameId}>
                                                    {t('worktreeBranchName')} <span>{t('worktreeRequired')}</span>
                                                </label>
                                                <TextField
                                                    id={branchNameId}
                                                    required
                                                    placeholder={t('worktreeBranchExample')}
                                                    className={styles.input ?? ''}
                                                    value={dialog.branchName}
                                                    onChange={dialog.setBranchName}
                                                    disabled={locked}
                                                />
                                            </div>
                                        ) : null}
                                    </div>
                                    <div className={styles.destination}>
                                        <div className={styles.field}>
                                            <label htmlFor={basePathId}>{t('worktreeBasePath')}</label>
                                            <div ref={dialog.picker} className={styles.picker}>
                                                <TextField
                                                    id={basePathId}
                                                    required
                                                    className={styles.input ?? ''}
                                                    value={dialog.basePath}
                                                    onChange={dialog.setBasePath}
                                                    disabled={locked}
                                                />
                                                <Button disabled={locked} onClick={() => void dialog.pickBasePath()}>
                                                    {dialog.action === 'pick' ? <Spinner /> : null}
                                                    {t('browse')}
                                                </Button>
                                            </div>
                                        </div>
                                        <div className={styles.field}>
                                            <label htmlFor={folderNameId}>
                                                {t('worktreeFolderName')} <span>{t('worktreeRequired')}</span>
                                            </label>
                                            <TextField
                                                id={folderNameId}
                                                required
                                                placeholder={t('worktreeFolderExample')}
                                                className={styles.input ?? ''}
                                                value={dialog.folderName}
                                                onChange={dialog.setFolderName}
                                                disabled={locked}
                                                error={dialog.invalidFolder ? t('worktreeInvalidFolder') : undefined}
                                            />
                                        </div>
                                    </div>
                                    <dl>
                                        <div>
                                            <dt>{t('worktreeResultPath')}</dt>
                                            <dd className={dialog.resultPath ? undefined : styles.pathHint}>
                                                {dialog.resultPath ??
                                                    (dialog.invalidFolder
                                                        ? '-'
                                                        : t(dialog.basePath.trim() ? 'worktreeResultPathHint' : 'worktreeBasePathHint'))}
                                            </dd>
                                        </div>
                                    </dl>
                                </>
                            )}
                        </>
                    ) : null}
                    {error ? (
                        <p role="alert" tabIndex={-1} className={styles.error}>
                            {t(error)}
                        </p>
                    ) : null}
                </div>
            </Modal>
        </div>
    );
}
