import { Button, type DshLocaleCode } from '@kalex/dsh-core';
import { useState } from 'react';
import { PACKAGE_ID } from '../../src/shared/constants/constants.ts';
import styles from './demo.module.scss';
import { RegisteredAction, RegisteredSettings, useDemoThemeProps } from './demoSlots.tsx';
import { mode } from './options.ts';
import { demoLabels, translate } from './translate.ts';

export function SettingsDemo({ locale }: { locale: DshLocaleCode }) {
    const t = translate(locale);
    const theme = useDemoThemeProps();
    const labels = demoLabels[locale];
    const bundle = mode !== 'action';
    const [hidden, setHidden] = useState(false);
    return (
        <div className={styles.settings}>
            <div className={styles.frame}>
                <div className={styles.crumb}>
                    {labels.plugins} / <strong>{labels.installed}</strong>
                </div>
                <div className={styles.content}>
                    <div className={styles.identity}>
                        {bundle ? <img src={new URL('../../assets/icon.svg', import.meta.url).href} alt="" /> : null}
                        <div>
                            <h1>Agents Router</h1>
                            <code className={styles.packageName}>{PACKAGE_ID}</code>
                        </div>
                        <div data-slot="plugins.detail.actions">
                            <RegisteredAction t={t} {...theme} subject={{ kind: bundle ? 'bundle' : 'row', pkg: { name: PACKAGE_ID } }} />
                        </div>
                    </div>
                    {bundle ? (
                        <>
                            <div className={styles.tabs}>
                                <span>{labels.overview}</span>
                                <strong>{labels.settings}</strong>
                            </div>
                            {mode === 'entries' && (
                                <div className={styles.row}>
                                    <Button size="small" onClick={() => setHidden(!hidden)}>
                                        {hidden ? labels.showForm : labels.hideForm}
                                    </Button>
                                    <a className={styles.jump} href="#router-panel">
                                        {labels.toRouter}
                                    </a>
                                </div>
                            )}
                            <section data-slot="plugins.bundle.config" hidden={hidden}>
                                <RegisteredSettings view="page" t={t} {...theme} />
                            </section>
                            <div className={styles.components}>
                                <strong>{labels.components}</strong>
                                <div className={styles.component}>
                                    <div>
                                        <strong>Agents Router</strong>
                                        <code className={styles.packageName}>{PACKAGE_ID}</code>
                                    </div>
                                    <span>{labels.enabled}</span>
                                </div>
                            </div>
                        </>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
