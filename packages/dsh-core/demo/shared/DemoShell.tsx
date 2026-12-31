import { Button, type DshLocaleCode, type DshThemeMode, NotificationHost } from '@kalex/dsh-core';
import type { ReactNode } from 'react';
import { ShellTheme } from '../../src/hooks/useEffectiveTheme.ts';
import styles from './DemoShell.module.scss';
import { useDemoShell } from './useDemoShell.ts';

interface DemoShellProps {
    readonly title: string;
    readonly children: (settings: { readonly locale: DshLocaleCode; readonly theme: DshThemeMode }) => ReactNode;
}

export function DemoShell({ title, children }: DemoShellProps) {
    const { locale, theme, themeId, labels, width, setWidth, toggleTheme, toggleLocale } = useDemoShell();
    return (
        <ShellTheme value={theme}>
            <main className={`dsh-core-root ${styles.page}`} data-theme={themeId} data-width={width} lang={locale}>
                <header className={styles.bar}>
                    <div>
                        <h1>{title}</h1>
                        <p>{labels.note}</p>
                    </div>
                    <div className={styles.controls}>
                        <span>{labels.width}</span>
                        {[360, 540, 770, 780].map(size => (
                            <Button key={size} size="small" variant={width === size ? 'primary' : 'secondary'} onClick={() => setWidth(size)}>
                                {size} px
                            </Button>
                        ))}
                        <Button size="small" onClick={toggleTheme}>
                            {theme === 'dark' ? labels.light : labels.dark}
                        </Button>
                        <Button size="small" onClick={toggleLocale}>
                            {labels.language}
                        </Button>
                    </div>
                </header>
                <div className={styles.panel}>{children({ locale, theme })}</div>
                <NotificationHost locale={locale} />
            </main>
        </ShellTheme>
    );
}
