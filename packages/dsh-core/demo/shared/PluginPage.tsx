import { type DshLocaleCode, StatusDot } from '@kalex/dsh-core';
import type { ReactNode } from 'react';
import { shellLabels } from './constants/localizations/shell.ts';
import styles from './PluginPage.module.scss';

interface PluginPageProps {
    readonly title: string;
    readonly icon?: string;
    readonly locale: DshLocaleCode;
    readonly children: ReactNode;
}

export function PluginPage({ title, locale, children, icon = '/icon.svg' }: PluginPageProps) {
    const labels = shellLabels[locale];
    const packageName = `@kalex/dsh-${title.toLowerCase().replaceAll(' ', '-')}`;
    return (
        <div className={styles.bundle}>
            <header className={styles.header}>
                <span>{labels.installed}</span>
                <div className={styles.identity}>
                    <img src={icon} width="46" height="46" alt="" />
                    <div>
                        <h2>{title}</h2>
                        <code>{packageName}</code>
                    </div>
                </div>
                <div className={styles.tabs}>
                    <span>{labels.overview}</span>
                    <strong>{labels.settings}</strong>
                </div>
            </header>
            {children}
            <footer className={styles.footer}>
                <h3>{labels.components}</h3>
                <div className={styles.component}>
                    <div>
                        {title}
                        <code>{packageName}</code>
                    </div>
                    <span>
                        <StatusDot /> {labels.enabled}
                    </span>
                </div>
            </footer>
        </div>
    );
}
