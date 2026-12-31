import { type DshLocalizedSlotProps, IconButton, OutlineSettingsIcon, useEffectiveTheme } from '@kalex/dsh-core';
import { GlobalSettingsDialog } from './GlobalSettingsDialog.tsx';
import { useSettingsDialog } from './hooks/useSettingsDialog.ts';
import styles from './settingsStyles.module.scss';

export function SettingsGear({ t }: DshLocalizedSlotProps) {
    const dialog = useSettingsDialog();
    const theme = useEffectiveTheme(dialog.editor?.settings?.theme);
    return (
        <div className={`ar-settings-root ${styles.action}`} data-theme={theme}>
            <IconButton className={styles.gear ?? ''} tooltip={t('settingsAction')} onClick={dialog.show}>
                <OutlineSettingsIcon />
            </IconButton>
            <GlobalSettingsDialog dialog={dialog} t={t} />
        </div>
    );
}
