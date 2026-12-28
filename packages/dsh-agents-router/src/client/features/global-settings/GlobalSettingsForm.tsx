import { Button, type DshLocalizedSlotProps, Spinner, SwitchControl, ThemedSelect } from '@kalex/dsh-core';
import { useId } from 'react';
import type { useGlobalSettings } from './hooks/useGlobalSettings.ts';
import { useSettingsFocus } from './hooks/useSettingsFocus.ts';
import styles from './settingsStyles.module.scss';

const intervals = [2000, 3000, 5000, 10000] as const;

interface GlobalSettingsFormProps extends DshLocalizedSlotProps {
    editor: NonNullable<ReturnType<typeof useGlobalSettings>>;
    readonly onPage?: boolean;
}

export function GlobalSettingsForm({ editor, t, onPage = false }: GlobalSettingsFormProps) {
    const loggingId = useId();
    const { settings, loadFailed, busy, reload, update, resetDefaults, save } = editor;
    const focus = useSettingsFocus(busy || (!settings && !loadFailed), onPage);
    return (
        <section ref={focus.section} id="agents-router-global-settings" className={styles.card} onFocusCapture={focus.onFocusCapture}>
            {settings ? (
                <form
                    className={styles.form}
                    onSubmit={event => {
                        event.preventDefault();
                        focus.remember('save');
                        void save();
                    }}>
                    <code className={styles.storage}>~/.dsh/agents-router/global-settings.json</code>
                    <div className={styles.fields}>
                        <div className={styles.row}>
                            <label className={styles.copy} htmlFor="ar-theme">
                                <strong>{t('theme')}</strong>
                                <small>{t('themeHint')}</small>
                            </label>
                            <ThemedSelect
                                id="ar-theme"
                                className={styles.select ?? ''}
                                value={settings.theme}
                                disabled={busy}
                                onChange={value => update('theme', value)}
                                options={[
                                    { value: 'auto', label: t('autoTheme') },
                                    { value: 'dark', label: t('dark') },
                                    { value: 'light', label: t('light') }
                                ]}
                            />
                        </div>
                        <div className={styles.row}>
                            <label className={styles.copy} htmlFor="ar-polling">
                                <strong>{t('polling')}</strong>
                                <small>{t('pollingHint')}</small>
                            </label>
                            <ThemedSelect
                                id="ar-polling"
                                className={styles.select ?? ''}
                                value={String(settings.pollingIntervalMs)}
                                disabled={busy}
                                onChange={value => {
                                    const interval = intervals.find(ms => String(ms) === value);
                                    if (interval) update('pollingIntervalMs', interval);
                                }}
                                options={intervals.map(ms => ({ value: String(ms), label: `${ms / 1000} ${t('seconds')}` }))}
                            />
                        </div>
                        <div className={styles.row}>
                            <label className={styles.copy} htmlFor={loggingId}>
                                <strong id="ar-global-logging-label">{t('globalLogging')}</strong>
                                <small>{t('loggingHint')}</small>
                            </label>
                            <SwitchControl
                                id={loggingId}
                                className={styles.switch ?? ''}
                                checked={settings.globalLogging}
                                disabled={busy}
                                onChange={checked => update('globalLogging', checked)}
                            />
                        </div>
                    </div>
                    <div className={styles.buttons}>
                        <Button disabled={busy} onClick={resetDefaults}>
                            {t('resetDefaults')}
                        </Button>
                        <Button variant="primary" type="submit" disabled={busy}>
                            {t(busy ? 'saving' : 'save')}
                        </Button>
                    </div>
                </form>
            ) : loadFailed ? (
                <div className={styles.retry}>
                    <Button
                        onClick={() => {
                            focus.remember('retry');
                            void reload();
                        }}>
                        {t('retry')}
                    </Button>
                </div>
            ) : (
                <Spinner />
            )}
        </section>
    );
}
