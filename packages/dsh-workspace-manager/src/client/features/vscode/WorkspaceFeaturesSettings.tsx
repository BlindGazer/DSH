import { Button, cx, Notification, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import type { Translate } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { SettingRow } from '../manage-workspaces/components/SettingRow.tsx';
import styles from '../manage-workspaces/WorkspaceManager.module.scss';
import { useVscodeSettings } from './hooks/useVscodeSettings.ts';

interface WorkspaceFeaturesSettingsProps {
    readonly t: Translate;
}

export function WorkspaceFeaturesSettings({ t }: WorkspaceFeaturesSettingsProps) {
    const theme = useEffectiveTheme();
    const { enabled, ready, saving, error, update, dismissError, retry } = useVscodeSettings();
    return (
        <section className={cx('dsh-core-root', styles.settings, styles.features)} data-theme={theme}>
            <h2>{t('featuresTitle')}</h2>
            <SettingRow
                id="vscode"
                label={t('vscodeFeature')}
                note={t('vscodeFeatureNote')}
                checked={enabled}
                disabled={!ready || saving}
                onChange={value => void update(value)}
            />
            {saving || (!ready && error === undefined) ? <Spinner /> : null}
            {error === 'featuresLoadFailed' ? (
                <div>
                    <p>{t(error)}</p>
                    <Button onClick={retry}>{t('retry')}</Button>
                </div>
            ) : error === 'featuresSaveFailed' ? (
                <Notification
                    severity="error"
                    title={t('featuresTitle')}
                    message={t(error)}
                    onClose={dismissError}
                    copyLabel={t('vscodeCopy')}
                    closeLabel={t('close')}
                />
            ) : null}
        </section>
    );
}
