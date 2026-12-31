import { Button, cx, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import type { Translate } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { useWorkspaceSettingsFocus } from '../hooks/useWorkspaceSettingsFocus.ts';
import { SettingRow } from '../manage-workspaces/components/SettingRow.tsx';
import styles from '../manage-workspaces/WorkspaceManager.module.scss';
import { useVscodeSettings } from './hooks/useVscodeSettings.ts';

interface WorkspaceFeaturesSettingsProps {
    readonly t: Translate;
}

export function WorkspaceFeaturesSettings({ t }: WorkspaceFeaturesSettingsProps) {
    const theme = useEffectiveTheme();
    const { enabled, ready, saving, failed, rejected, update, retry } = useVscodeSettings();
    const focus = useWorkspaceSettingsFocus(saving || (!ready && !failed));
    return (
        <section {...focus} className={cx('dsh-core-root', styles.settings, styles.features)} data-theme={theme}>
            <h2>{t('featuresTitle')}</h2>
            <div className={styles.group}>
                <SettingRow
                    error={rejected ? t('settingRejected') : undefined}
                    label={t('vscodeFeature')}
                    note={t('vscodeFeatureNote')}
                    checked={enabled}
                    disabled={!ready || saving}
                    onChange={value => void update(value)}
                />
            </div>
            {saving || (!ready && !failed) ? <Spinner /> : null}
            {failed ? (
                <div>
                    <p className={styles.error}>{t('featuresLoadFailed')}</p>
                    <Button onClick={retry}>{t('retry')}</Button>
                </div>
            ) : null}
        </section>
    );
}
