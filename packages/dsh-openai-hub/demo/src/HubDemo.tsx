import { Button, NotificationHost } from '@kalex/dsh-core';
import { CodexModelsFooterEntry } from '../../src/client/features/settings/CodexModelsFooterEntry.tsx';
import { CodexQuotaDock } from '../../src/client/features/settings/CodexQuotaDock.tsx';
import styles from './demo.module.scss';
import { scenes } from './demoRemote.ts';
import { useHubDemo } from './useHubDemo.ts';

export function HubDemo() {
    const demo = useHubDemo();
    return (
        <main className={`dsh-core-root ${styles.page}`} data-theme={demo.theme} lang={demo.locale} onClickCapture={demo.verify}>
            <header className={styles.toolbar}>
                <div>
                    <h1>{demo.labels.title}</h1>
                    <p>{demo.labels.note}</p>
                </div>
                <div className={styles.options}>
                    <span>{demo.labels.width}</span>
                    {[320, 360, 390, 539, 540, 760].map(width => (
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
                    <Button size="sm" onClick={demo.measure} disabled={demo.chat}>
                        {demo.labels.measure}
                    </Button>
                    <Button size="sm" onClick={demo.reset}>
                        {demo.labels.reset}
                    </Button>
                </div>
                <div className={styles.options}>
                    {scenes.map(scene => (
                        <Button key={scene} variant={scene === demo.scene ? 'primary' : 'secondary'} onClick={() => demo.setScene(scene)}>
                            {demo.labels[scene]}
                        </Button>
                    ))}
                    <Button onClick={demo.toggleChat}>{demo.chat ? demo.labels.models : demo.labels.chat}</Button>
                </div>
                {demo.results.length > 0 && <output>{demo.results.join(' / ')}</output>}
            </header>
            <div className={styles.stage}>
                <div className={styles.frame} data-width={demo.width}>
                    {demo.chat ? (
                        <div className={styles.chat}>
                            <span>{demo.modelName}</span>
                            <CodexQuotaDock
                                directories={demo.directories}
                                sessionId="demo"
                                controller={demo.controller}
                                locale={demo.locale}
                                text={demo.text}
                            />
                        </div>
                    ) : (
                        <CodexModelsFooterEntry controller={demo.controller} locale={demo.locale} text={demo.text} />
                    )}
                </div>
            </div>
            <NotificationHost locale={demo.locale} theme={demo.theme} />
        </main>
    );
}
