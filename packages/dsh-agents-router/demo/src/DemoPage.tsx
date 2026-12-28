import { Button, NotificationHost, Spinner, ThemedSelect, useEffectiveTheme } from '@kalex/dsh-core';
import { lazy, Suspense } from 'react';
import { CoreControl } from './CoreControl.tsx';
import styles from './demo.module.scss';
import { applyTheme, example, examples, mode, modes, navigate } from './options.ts';
import { demoLabels } from './translate.ts';
import { useDemoOptions } from './useDemoOptions.ts';

const Router = lazy(async () => ({ default: (await import('./RouterDemo.tsx')).RouterDemo }));
const Settings = lazy(async () => ({ default: (await import('./SettingsDemo.tsx')).SettingsDemo }));

export function DemoPage() {
    const theme = useEffectiveTheme();
    const withRouter = mode === 'router' || mode === 'combined' || mode === 'entries';
    const { locale, narrow, toggleLocale, toggleWidth } = useDemoOptions();
    const labels = demoLabels[locale];
    const scenes = withRouter ? examples : examples.filter(item => item.value !== 'long' && item.value !== 'empty');
    return (
        <div className={`dsh-core-root ${styles.page}`} data-theme={theme} data-narrow={narrow}>
            <header className={styles.toolbar}>
                <strong>Agents Router</strong>
                <ThemedSelect
                    className={styles.mode ?? ''}
                    size="small"
                    value={mode}
                    options={modes.map(item => ({ value: item.value, label: item[locale] }))}
                    onChange={value => navigate('mode', value)}
                />
                <ThemedSelect
                    className={styles.example ?? ''}
                    size="small"
                    value={example}
                    options={scenes.map(item => ({ value: item.value, label: item[locale] }))}
                    disabled={mode === 'core'}
                    onChange={value => navigate('example', value)}
                />
                <Button size="small" onClick={() => applyTheme(theme !== 'dark')}>
                    {theme === 'dark' ? labels.light : labels.dark}
                </Button>
                <Button size="small" onClick={toggleLocale}>
                    {locale === 'ru' ? 'EN' : 'RU'}
                </Button>
                <Button size="small" onClick={toggleWidth}>
                    {narrow ? labels.wide : '360 px'}
                </Button>
                <Button size="small" onClick={() => location.reload()}>
                    {labels.reset}
                </Button>
            </header>
            <div className={styles.workspace}>
                {mode === 'core' || mode === 'combined' ? <CoreControl locale={locale} /> : null}
                <Suspense fallback={<Spinner />}>
                    {mode === 'config' || mode === 'action' || mode === 'entries' ? <Settings locale={locale} /> : null}
                    {withRouter ? (
                        <div id="router-panel" className={styles.slot} data-slot="conversation.view">
                            <Router locale={locale} />
                        </div>
                    ) : null}
                </Suspense>
                {mode === 'config' || mode === 'action' ? <CoreControl locale={locale} /> : null}
            </div>
            <NotificationHost locale={locale} theme={theme} />
        </div>
    );
}
