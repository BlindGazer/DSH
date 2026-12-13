import { Button, cx, Modal, Spinner, Tooltip, useEffectiveTheme } from '@kalex/dsh-core';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
import { useWorkspaceEditor } from '../hooks/useWorkspaceEditor.ts';
import type { WorkspaceEditActions } from '../models/WorkspaceEditActions.ts';
import type { WorkspaceEditTarget } from '../models/WorkspaceEditTarget.ts';
import { getPathBasename } from '../services/workspaceLabels.ts';
import styles from '../WorkspaceManager.module.scss';
import { DirectoryRow } from './DirectoryRow.tsx';

export interface WorkspaceEditorProps extends WorkspaceEditActions {
    readonly mobile?: boolean;
    readonly target: WorkspaceEditTarget;
    readonly onClose: () => void;
    readonly t: Translate;
}

export function WorkspaceAddirModal({ mobile, target, onClose, rename, removeWorkspace, pick, t }: WorkspaceEditorProps) {
    const editor = useWorkspaceEditor(target, { rename, removeWorkspace, pick }, onClose, t);
    const theme = useEffectiveTheme();
    return (
        <div className={cx('dsh-core-root', styles.root)} data-theme={theme}>
            <Modal
                open={!editor.picking}
                title={t('title')}
                closeLabel={t('close')}
                onClose={editor.close}
                cardClassName={styles.modal ?? ''}>
                <div className={styles.editor} data-testid={TestId.WorkspaceManager.Editor}>
                    <input
                        className={styles.name}
                        value={editor.title}
                        disabled={editor.busy || editor.picking}
                        // biome-ignore lint/a11y/noAutofocus: На мобильном устройстве не открываем клавиатуру до нажатия.
                        autoFocus={!mobile}
                        onChange={event => editor.setTitle(event.target.value)}
                    />
                    {editor.confirmRemove ? (
                        <div className={styles.confirm}>
                            <p>{t('unlinkNote')}</p>
                            <div className={styles.confirmActions}>
                                <Button disabled={editor.busy || editor.picking} onClick={() => editor.setConfirmRemove(false)}>
                                    {t('cancel')}
                                </Button>
                                <Button
                                    variant="danger"
                                    disabled={editor.busy || editor.picking}
                                    onClick={() => {
                                        void editor.remove();
                                    }}>
                                    {t('confirmUnlink')}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className={styles.source}>
                            <h3 className={styles.heading}>{t('folders')}</h3>
                            {editor.loading ? (
                                <Spinner />
                            ) : !editor.loaded ? (
                                <Button onClick={() => editor.setReload(value => value + 1)}>{t('retry')}</Button>
                            ) : (
                                <div className={styles.folderList} data-testid={TestId.WorkspaceManager.DirectoryList}>
                                    <div className={styles.folder}>
                                        <div className={styles.folderInfo}>
                                            <span className={styles.folderName}>{getPathBasename(target.path)}</span>
                                            <Tooltip content={target.path} triggerElement="span">
                                                <span className={styles.folderPath}>{target.path}</span>
                                            </Tooltip>
                                        </div>
                                        <span className={styles.primary}>{t('primary')}</span>
                                    </div>
                                    {editor.directories.map((directory, index) => (
                                        <DirectoryRow
                                            key={directory.path}
                                            directory={directory}
                                            index={index}
                                            busy={editor.busy || editor.picking}
                                            setDirectories={editor.setDirectories}
                                            t={t}
                                        />
                                    ))}
                                    <Button
                                        className={styles.addFolder ?? ''}
                                        disabled={editor.busy || editor.picking}
                                        onClick={() => {
                                            void editor.add();
                                        }}>
                                        {editor.picking ? <Spinner markLoadingRoot={false} /> : undefined}
                                        {t('add')}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                    {editor.error !== undefined ? <div className={styles.error}>{editor.error}</div> : undefined}
                    <div className={styles.modalActions}>
                        <Button
                            variant="danger"
                            disabled={editor.busy || editor.picking || editor.loading}
                            onClick={() => editor.setConfirmRemove(true)}>
                            {t('unlink')}
                        </Button>
                        <span className={styles.footerSpacer} />
                        <Button disabled={editor.busy || editor.picking} onClick={editor.close}>
                            {t('cancel')}
                        </Button>
                        <Button
                            variant="primary"
                            disabled={editor.busy || editor.picking || !editor.loaded || editor.confirmRemove || !editor.title.trim()}
                            onClick={() => {
                                void editor.save();
                            }}>
                            {editor.busy ? <Spinner markLoadingRoot={false} /> : undefined}
                            {t('save')}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
