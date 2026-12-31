import { type DshLocalizedSlotProps, useEffectiveTheme } from '@kalex/dsh-core';
import { useRef } from 'react';
import { GlobalSettingsForm } from './GlobalSettingsForm.tsx';
import { useGlobalSettings } from './hooks/useGlobalSettings.ts';
import { useSettingsPageDeferred } from './hooks/useSettingsDialog.ts';
import { pageEditor } from './settingsEditor.ts';
import styles from './settingsStyles.module.scss';

export function GlobalSettingsCard({ t }: DshLocalizedSlotProps) {
    const deferred = useSettingsPageDeferred();
    const editor = useGlobalSettings(deferred ? null : pageEditor);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const theme = useEffectiveTheme(editor?.settings?.theme, rootRef);
    if (!editor) return null;
    return (
        <div ref={rootRef} className={`ar-settings-root ${styles.root}`} data-theme={theme}>
            <GlobalSettingsForm t={t} editor={editor} showSaved />
        </div>
    );
}
