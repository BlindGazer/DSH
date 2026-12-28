import { Button, cx, Modal, RadioCardGroup, Spinner, SwitchControl, useEffectiveTheme } from '@kalex/dsh-core';
import { useId } from 'react';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
import { useWorkspaceDialogFocus } from '../../hooks/useWorkspaceDialogFocus.ts';
import dialogStyles from '../../WorkspaceDialog.module.scss';
import { WorkspaceFolderIcon } from '../../WorkspaceFolderIcon.tsx';
import { useWorkspacePermissions } from '../hooks/useWorkspacePermissions.ts';
import type { PermissionsRequest } from '../models/PermissionsRequest.ts';
import styles from '../WorkspaceManager.module.scss';

interface PermissionsModalProps {
    readonly request: PermissionsRequest;
    readonly onClose: () => void;
    readonly t: Translate;
}

export function PermissionsModal({ request, onClose, t }: PermissionsModalProps) {
    const theme = useEffectiveTheme();
    const groupId = useId();
    const permissions = useWorkspacePermissions(request, onClose);
    const { result, conflicting, saving, rejected, retry, close } = permissions;
    const form = useWorkspaceDialogFocus(saving || result === undefined, rejected || result === 'failed');
    if (!permissions.allowed) return null;
    return (
        <div className={cx('dsh-core-root', styles.root)} data-theme={theme}>
            <Modal
                open
                initialFocus="dialog"
                closeDisabled={saving}
                aria-label={t('permissions')}
                title={t('permissions')}
                closeLabel={t('close')}
                onClose={close}
                cardClassName={cx(styles.modal, dialogStyles.dialog)}
                headerClassName={dialogStyles.header}
                bodyClassName={dialogStyles.body}
                footerClassName={dialogStyles.actions}
                footer={
                    <>
                        <Button disabled={saving} onClick={close}>
                            {t('cancel')}
                        </Button>
                        {result === 'failed' || rejected ? (
                            <Button variant="primary" onClick={retry}>
                                {t(rejected ? 'permissionsReload' : 'retry')}
                            </Button>
                        ) : (
                            <Button variant="primary" disabled={!permissions.canSave} onClick={() => void permissions.save()}>
                                {saving ? <Spinner markLoadingRoot={false} /> : null}
                                {t(conflicting ? 'permissionsConfirm' : 'save')}
                            </Button>
                        )}
                    </>
                }>
                <div ref={form} className={styles.permissions} data-testid={TestId.WorkspaceManager.Permissions}>
                    <strong className={dialogStyles.name}>
                        <WorkspaceFolderIcon />
                        {request.displayTitle}
                    </strong>
                    {result === undefined ? (
                        <Spinner />
                    ) : result === 'failed' ? (
                        <div role="alert" tabIndex={-1} className={styles.error}>
                            {t('permissionsLoadFailed')}
                        </div>
                    ) : (
                        <>
                            {!result.enforceReadOnly ? <div className={styles.warning}>{t('permissionsDisabled')}</div> : null}
                            {conflicting ? (
                                <div className={styles.warning}>
                                    <div>
                                        {t('permissionsOwner')}: <code>{result.workspaceId}</code>
                                    </div>
                                    <RadioCardGroup
                                        name={groupId}
                                        label={t('permissionsConflict')}
                                        value={permissions.confirmRoot}
                                        options={result.conflicts.map(path => ({
                                            value: path,
                                            label: path,
                                            description: t('permissionsPreviousRoot')
                                        }))}
                                        onChange={permissions.setConfirmRoot}
                                        disabled={saving || rejected}
                                    />
                                </div>
                            ) : null}
                            <div className={styles.folderList} data-testid={TestId.WorkspaceManager.DirectoryList}>
                                {result.folders.map(folder => (
                                    <div key={folder.path} className={styles.folder} data-testid={TestId.WorkspaceManager.DirectoryRow}>
                                        <code className={styles.folderPath}>{folder.path}</code>
                                        {folder.primary ? (
                                            <>
                                                <span className={styles.primary}>{t('primary')}</span>
                                                {folder.readOnly ? <span>{t('readOnly')}</span> : null}
                                            </>
                                        ) : (
                                            <span className={styles.readOnly}>
                                                {t('readOnly')}
                                                <SwitchControl
                                                    aria-label={`${t('readOnly')}: ${folder.path}`}
                                                    className={styles.switchControl ?? ''}
                                                    checked={permissions.changes.get(folder.path) ?? folder.readOnly}
                                                    disabled={saving || rejected || conflicting}
                                                    onChange={checked => permissions.toggle(folder, checked)}
                                                />
                                            </span>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {result.folders.length === 1 && !conflicting ? <div>{t('permissionsSingle')}</div> : null}
                            {rejected ? (
                                <div role="alert" tabIndex={-1} className={styles.error}>
                                    {t('permissionsSaveFailed')}
                                </div>
                            ) : null}
                        </>
                    )}
                </div>
            </Modal>
        </div>
    );
}
