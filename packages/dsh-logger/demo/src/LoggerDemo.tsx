import { Button, type DshLocaleCode, type DshThemeMode, ThemedSelect } from '@kalex/dsh-core';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
import { loggerDictionaries } from '../../src/shared/constants/localizations/logger.ts';
import { demoLabels } from './constants/localizations/demo.ts';
import styles from './LoggerDemo.module.scss';
import { examples, scenarios } from './remote.ts';
import { useLoggerDemo } from './useLoggerDemo.ts';

interface LoggerDemoProps {
    readonly locale: DshLocaleCode;
    readonly theme: DshThemeMode;
}

export function LoggerDemo({ locale, theme }: LoggerDemoProps) {
    const { Settings, other, togglePage, paused, finishSaving, scenario, changeScenario, restart } = useLoggerDemo();
    const labels = demoLabels[locale];
    const dictionary: Readonly<Record<string, string>> = loggerDictionaries[locale];
    return (
        <>
            <div className={styles.simulation}>
                <label htmlFor="logger-scenario">{labels.scenario}</label>
                <Button size="small" onClick={togglePage}>
                    {other ? labels.back : labels.other}
                </Button>
                {paused ? (
                    <Button size="small" variant="primary" onClick={finishSaving}>
                        {labels.finish}
                    </Button>
                ) : null}
                <ThemedSelect
                    id="logger-scenario"
                    fullWidth
                    value={scenario}
                    options={scenarios.map(value => ({ value, label: labels[value] }))}
                    onChange={changeScenario}
                />
                <small>{labels.steps[scenario]}</small>
                <details>
                    <summary>{labels.examples}</summary>
                    <p>{labels.restart}</p>
                    <div className={styles.examples}>
                        {examples.map(example => (
                            <Button key={example} size="small" disabled={paused} onClick={() => restart(example)}>
                                {labels.startup[example]}
                            </Button>
                        ))}
                    </div>
                </details>
            </div>
            <div className={styles.frame}>
                <div className={styles.page}>
                    <PluginPage
                        title={other ? 'Agents Router' : 'Logger'}
                        locale={locale}
                        {...(other ? { icon: new URL('../../../dsh-agents-router/assets/icon.svg', import.meta.url).href } : {})}>
                        <div className={styles.slot} data-slot="plugins.bundle.config">
                            <Settings
                                view="page"
                                packageName={other ? '@kalex/dsh-agents-router' : '@kalex/dsh-logger'}
                                t={key => dictionary[key] ?? key}
                                useTheme={selector => selector({ active: { colorScheme: theme } })}
                            />
                        </div>
                    </PluginPage>
                </div>
            </div>
        </>
    );
}
