import { Button, cx, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
import { useWorkspaceSettingsFocus } from '../../hooks/useWorkspaceSettingsFocus.ts';
import { useGlobalConfig } from '../hooks/useGlobalConfig.ts';
import styles from '../WorkspaceManager.module.scss';
import { SettingRow } from './SettingRow.tsx';

export interface SettingsSectionProps {
    readonly t: Translate;
}

export function AddirSettingsSection({ t }: SettingsSectionProps) {
    const theme = useEffectiveTheme();
    const { config, busy, failed, rejected, retry, update, save } = useGlobalConfig();
    const focus = useWorkspaceSettingsFocus(busy || (!config && !failed));
    return (
        <section
            {...focus}
            className={cx('dsh-core-root', styles.settings)}
            data-theme={theme}
            data-testid={TestId.WorkspaceManager.Settings}>
            <p>{t('globalNote')}</p>
            {config === undefined ? (
                failed ? (
                    <div>
                        <p className={styles.error}>{t('globalLoadFailed')}</p>
                        <Button onClick={retry}>{t('retry')}</Button>
                    </div>
                ) : (
                    <Spinner />
                )
            ) : (
                <>
                    <div className={styles.group}>
                        <SettingRow
                            error={rejected === 'enableTools' ? t('settingRejected') : undefined}
                            label={t('tools')}
                            note={t('toolsNote')}
                            checked={config.enableTools}
                            disabled={busy}
                            onChange={value => update('enableTools', value)}
                        />
                        <SettingRow
                            error={rejected === 'enableContextInjection' ? t('settingRejected') : undefined}
                            label={t('context')}
                            note={t('contextNote')}
                            checked={config.enableContextInjection}
                            disabled={busy}
                            onChange={value => update('enableContextInjection', value)}
                        />
                        <SettingRow
                            error={rejected === 'enforceReadOnly' ? t('settingRejected') : undefined}
                            label={t('guard')}
                            note={t('guardNote')}
                            checked={config.enforceReadOnly}
                            disabled={busy}
                            onChange={value => update('enforceReadOnly', value)}
                        />
                    </div>
                    <div className={styles.save}>
                        <Button
                            variant="primary"
                            disabled={busy}
                            onClick={() => {
                                void save();
                            }}>
                            {busy ? <Spinner markLoadingRoot={false} /> : undefined}
                            {t('save')}
                        </Button>
                    </div>
                </>
            )}
        </section>
    );
}
