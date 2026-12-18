import { Button } from '@kalex/dsh-core';
import { CodexModelsFooterEntry } from '../../src/client/features/settings/CodexModelsFooterEntry.tsx';
import styles from './demo.module.scss';
import { useHubDemo } from './useHubDemo.ts';

export function HubDemo() {
    const demo = useHubDemo();
    return (
        <main className={`dsh-core-root ${styles.page}`} data-theme={demo.theme} lang={demo.locale}>
            <header className={styles.toolbar}>
                <div>
                    <h1>{demo.labels.title}</h1>
                    <p>{demo.labels.note}</p>
                </div>
                <div className={styles.options}>
                    <span>{demo.labels.width}</span>
                    {[320, 390, 539, 540, 760].map(width => (
                        <Button
                            key={width}
                            size="sm"
                            variant={demo.width === width ? 'primary' : 'secondary'}
                            onClick={() => demo.setWidth(width)}>
                            {width} px
                        </Button>
                    ))}
                    <Button size="sm" onClick={demo.toggleLimits}>
                        {demo.twoLimits ? demo.labels.single : demo.labels.double}
                    </Button>
                    <Button size="sm" onClick={demo.toggleTheme}>
                        {demo.theme === 'light' ? demo.labels.dark : demo.labels.light}
                    </Button>
                    <Button size="sm" onClick={demo.toggleLocale}>
                        {demo.locale === 'ru' ? 'EN' : 'RU'}
                    </Button>
                    <Button size="sm" onClick={demo.measure}>
                        {demo.labels.measure}
                    </Button>
                    <Button size="sm" onClick={demo.reset}>
                        {demo.labels.reset}
                    </Button>
                </div>
                {demo.results.length > 0 && <output>{demo.results.join(' / ')}</output>}
            </header>
            <div className={styles.stage}>
                <div className={styles.frame} data-width={demo.width}>
                    <CodexModelsFooterEntry controller={demo.controller} locale={demo.locale} text={demo.text} />
                </div>
            </div>
        </main>
    );
}
