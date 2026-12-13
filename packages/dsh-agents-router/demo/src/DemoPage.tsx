import { Button, Spinner, ThemedSelect, useEffectiveTheme } from '@kalex/dsh-core';
import { lazy, Suspense } from 'react';
import { CoreControl } from './CoreControl.tsx';
import styles from './demo.module.scss';
import { applyTheme, example, examples, mode, modes, navigate } from './options.ts';

const Router = lazy(async () => ({ default: (await import('./RouterDemo.tsx')).RouterDemo }));
const Settings = lazy(async () => ({ default: (await import('./SettingsDemo.tsx')).SettingsDemo }));

export function DemoPage() {
    const theme = useEffectiveTheme();
    const withRouter = mode === 'router' || mode === 'combined';
    return (
        <div className={`dsh-core-root ${styles.page}`} data-theme={theme}>
            <header className={styles.toolbar}>
                <strong>Agents Router</strong>
                <ThemedSelect
                    className={styles.mode ?? ''}
                    size="small"
                    value={mode}
                    options={modes}
                    onChange={value => navigate('mode', value)}
                />
                <ThemedSelect
                    className={styles.example ?? ''}
                    size="small"
                    value={example}
                    options={examples}
                    disabled={!withRouter}
                    onChange={value => navigate('example', value)}
                />
                <Button size="small" onClick={() => applyTheme(theme !== 'dark')}>
                    {theme === 'dark' ? 'Светлая тема' : 'Темная тема'}
                </Button>
                <Button size="small" onClick={() => location.reload()}>
                    Сбросить пример
                </Button>
            </header>
            <div className={styles.workspace}>
                {mode === 'core' || mode === 'combined' ? <CoreControl /> : null}
                <Suspense fallback={<Spinner />}>
                    {withRouter ? (
                        <div className={styles.slot} data-slot="conversation.view">
                            <Router />
                        </div>
                    ) : null}
                    {mode === 'config' || mode === 'action' ? <Settings /> : null}
                </Suspense>
                {mode === 'config' || mode === 'action' ? <CoreControl /> : null}
            </div>
        </div>
    );
}
