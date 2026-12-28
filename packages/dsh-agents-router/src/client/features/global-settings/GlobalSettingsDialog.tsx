import { type DshLocalizedSlotProps, Modal } from '@kalex/dsh-core';
import { GlobalSettingsForm } from './GlobalSettingsForm.tsx';
import { settingsTitleId, type useSettingsDialog } from './hooks/useSettingsDialog.ts';
import styles from './settingsStyles.module.scss';

interface GlobalSettingsDialogProps extends DshLocalizedSlotProps {
    dialog: ReturnType<typeof useSettingsDialog>;
}

export function GlobalSettingsDialog({ t, dialog }: GlobalSettingsDialogProps) {
    if (!dialog.editor) return null;
    return (
        <Modal
            open={dialog.open}
            onClose={dialog.close}
            closeDisabled={dialog.editor.busy}
            initialFocus="dialog"
            closeLabel={t('close')}
            cardClassName={styles.dialog ?? ''}
            headerClassName={styles.header}
            bodyClassName={styles.body}
            title={
                <h2 className={styles.heading} id={settingsTitleId} tabIndex={-1}>
                    {t('globalSettings')}
                </h2>
            }>
            <GlobalSettingsForm editor={dialog.editor} t={t} />
        </Modal>
    );
}
