import { type DshLocaleCode, type DshThemeMode, ThemedSelect } from '@kalex/dsh-core';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
import { LoggerSettingsSection } from '../../src/client/LoggerSettingsSection.tsx';
import { loggerDictionaries } from '../../src/shared/constants/localizations/logger.ts';
import { demoLabels } from './constants/localizations/demo.ts';
import styles from './LoggerDemo.module.scss';
import { scenarios } from './remote.ts';
import { useLoggerDemo } from './useLoggerDemo.ts';

interface LoggerDemoProps {
    readonly locale: DshLocaleCode;
    readonly theme: DshThemeMode;
}

export function LoggerDemo({ locale }: LoggerDemoProps) {
    const { remote, scenario, changeScenario } = useLoggerDemo();
    const labels = demoLabels[locale];
    return (
        <>
            <div className={styles.simulation}>
                <label htmlFor="logger-scenario">{labels.scenario}</label>
                <ThemedSelect
                    id="logger-scenario"
                    fullWidth
                    value={scenario}
                    options={scenarios.map(value => ({ value, label: labels[value] }))}
                    onChange={changeScenario}
                />
            </div>
            <PluginPage title="Logger" locale={locale}>
                <LoggerSettingsSection remote={remote} text={key => loggerDictionaries[locale][key]} />
            </PluginPage>
        </>
    );
}
