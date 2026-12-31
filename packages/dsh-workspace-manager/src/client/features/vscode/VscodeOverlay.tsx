import { Button, cx, Modal, RadioCardGroup, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import { useId, useSyncExternalStore } from 'react';
import type { Translate } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { useWorkspaceDialogFocus } from '../hooks/useWorkspaceDialogFocus.ts';
import { WorkspaceDialog } from '../WorkspaceDialog.tsx';
import type { createVscodeWorkflow } from './services/vscodeWorkflow.ts';
import styles from './VscodeOverlay.module.scss';

interface VscodeOverlayProps {
    readonly workflow: ReturnType<typeof createVscodeWorkflow>;
    readonly t: Translate;
}

export function VscodeOverlay({ workflow, t }: VscodeOverlayProps) {
    const view = useSyncExternalStore(workflow.subscribe, workflow.getSnapshot);
    const form = useWorkspaceDialogFocus(view?.isLaunching ?? false);
    const theme = useEffectiveTheme();
    const groupId = useId();
    if (view === undefined) return null;
    const { close, isLaunching } = view;
    return (
        <div className={cx('dsh-core-root', styles.root)} data-theme={theme}>
            {view.kind === 'pending' ? (
                <Modal
                    open
                    initialFocus="dialog"
                    aria-label={t('vscodeOpening')}
                    onClose={close}
                    closeDisabled={isLaunching}
                    cardClassName={styles.pendingCard ?? ''}>
                    <div className={styles.progress}>
                        <Spinner /> {t('vscodeOpening')}
                    </div>
                </Modal>
            ) : (
                <WorkspaceDialog
                    open
                    closeDisabled={isLaunching}
                    title={t('vscodeTitle')}
                    closeLabel={t('close')}
                    onClose={close}
                    footer={
                        <>
                            <Button disabled={isLaunching} onClick={close}>
                                {t('cancel')}
                            </Button>
                            <Button variant="primary" disabled={isLaunching || view.selection === ''} onClick={view.submit}>
                                {isLaunching ? <Spinner /> : null}
                                {t('vscodeOpen')}
                            </Button>
                        </>
                    }>
                    <div ref={form}>
                        <RadioCardGroup
                            name={groupId}
                            className={styles.files ?? ''}
                            label={t('vscodeSelectWorkspace')}
                            value={view.selection}
                            options={view.files.map(file => ({
                                value: file,
                                label: file.split(/[\\/]/).at(-1) ?? file,
                                description: file
                            }))}
                            onChange={view.setSelection}
                            disabled={isLaunching}
                        />
                    </div>
                </WorkspaceDialog>
            )}
        </div>
    );
}
