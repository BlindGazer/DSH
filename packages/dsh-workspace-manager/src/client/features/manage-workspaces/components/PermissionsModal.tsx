import { Button, cx, Modal, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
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
    const { allowed, result, retry } = useWorkspacePermissions(request, onClose);
    if (!allowed) return null;
    return (
        <div className={cx('dsh-core-root', styles.root)} data-theme={theme}>
            <Modal open title={t('permissions')} closeLabel={t('close')} onClose={onClose} cardClassName={styles.modal ?? ''}>
                <div className={styles.permissions} data-testid={TestId.WorkspaceManager.Permissions}>
                    <strong>{request.displayTitle}</strong>
                    {result === undefined ? (
                        <Spinner />
                    ) : result === 'failed' ? (
                        <div className={styles.error}>{t('permissionsLoadFailed')}</div>
                    ) : (
                        <>
                            {!result.enforceReadOnly ? <div className={styles.warning}>{t('permissionsDisabled')}</div> : null}
                            {result.conflicts.length > 0 ? (
                                <div className={styles.warning}>
                                    {t('permissionsConflict')}
                                    {result.conflicts.map(path => <div key={path}><code>{path}</code></div>)}
                                </div>
                            ) : null}
                            <div className={styles.folderList} data-testid={TestId.WorkspaceManager.DirectoryList}>
                                {result.folders.map(folder => (
                                    <div key={folder.path} className={styles.folder} data-testid={TestId.WorkspaceManager.DirectoryRow}>
                                        <code className={styles.folderPath}>{folder.path}</code>
                                        {folder.primary ? <span className={styles.primary}>{t('primary')}</span> : null}
                                        {folder.readOnly ? <span>{t('readOnly')}</span> : null}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                    <div className={styles.modalActions}>
                        {result === 'failed' ? <Button onClick={retry}>{t('retry')}</Button> : null}
                        <Button onClick={onClose}>{t('close')}</Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
