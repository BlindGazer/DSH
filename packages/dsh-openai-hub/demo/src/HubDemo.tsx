import {
    Button,
    type DshThemeProps,
    getDshTheme,
    NotificationHost,
    publishNotification,
    TextField,
    ThemedSelect,
    withDshTheme
} from '@kalex/dsh-core';
import { useMemo } from 'react';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
import { DemoClipboard } from '../../../dsh-core/demo/src/DemoClipboard.tsx';
import { demoCopy, fourTypes } from '../../../dsh-core/demo/src/notificationSamples.ts';
import { useDemoClipboard } from '../../../dsh-core/demo/src/useDemoClipboard.ts';
import { proxyTranslator } from '../../../dsh-proxy-provider/demo/src/demoProxy.ts';
import { DemoForm, Footer as ProxyFooter } from '../../../dsh-proxy-provider/demo/src/demoSlots.ts';
import { demoFiles } from '../../../dsh-proxy-provider/test/fixtures/demoBackend.ts';
import { CodexQuotaDock } from '../../src/client/features/settings/CodexQuotaDock.tsx';
import styles from './demo.module.scss';
import { extraScenes, scenes } from './demoRemote.ts';
import { useHubDemo } from './useHubDemo.ts';

const icon = new URL('../../assets/icon.svg', import.meta.url).href;
const loggerIcon = new URL('../../../dsh-logger/assets/icon.svg', import.meta.url).href;
const ChatQuota = withDshTheme(CodexQuotaDock);

export function HubDemo() {
    const demo = useHubDemo();
    const proxyForm = useMemo(() => ({ active: demo.locale, files: demoFiles }), [demo.locale]);
    const clipboard = useDemoClipboard();
    const copy = demoCopy[demo.locale];
    const back = demo.page ? demo.labels.backPage : demo.labels.models;
    const other = demo.view === 'other';
    const useTheme: DshThemeProps['useTheme'] = select => select({ active: { colorScheme: getDshTheme(demo.theme).baseMode } });
    const panel = demo.panel && (
        <div data-slot={demo.panel.name}>
            <demo.panel.Component t={demo.text} useTheme={useTheme} {...(other || demo.page ? { view: 'page' as const } : {})} />
        </div>
    );
    return (
        <main
            className={`dsh-core-root ${styles.page}`}
            data-theme={demo.theme}
            lang={demo.locale}
            onClickCapture={demo.verify}
            onKeyDownCapture={demo.handleShortcut}>
            <header className={styles.toolbar}>
                <div>
                    <h1>{demo.labels.title}</h1>
                    <p>{demo.labels.note}</p>
                </div>
                <div className={styles.options}>
                    <span>{demo.labels.width}</span>
                    {[320, 360, 390, 539, 540, 760, 780].map(width => (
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
                    <Button size="sm" variant={demo.custom ? 'primary' : 'secondary'} onClick={demo.toggleCustom}>
                        {demo.labels.custom}
                    </Button>
                    <Button size="sm" onClick={demo.toggleLocale}>
                        {demo.locale === 'ru' ? 'EN' : 'RU'}
                    </Button>
                    <Button size="sm" onClick={demo.measure} disabled={demo.view !== 'settings'}>
                        {demo.labels.measure}
                    </Button>
                    <Button size="sm" onClick={demo.reset}>
                        {demo.labels.reset}
                    </Button>
                </div>
                <div className={styles.options}>
                    {!demo.chat && (
                        <Button onClick={demo.togglePage}>
                            {demo.view === 'settings' ? (demo.page ? demo.labels.models : demo.labels.page) : back}
                        </Button>
                    )}
                    {scenes.map(scene => (
                        <Button key={scene} variant={scene === demo.scene ? 'primary' : 'secondary'} onClick={() => demo.setScene(scene)}>
                            {demo.labels[scene]}
                        </Button>
                    ))}
                    <Button onClick={demo.toggleChat}>{demo.chat ? back : demo.labels.chat}</Button>
                    <Button onClick={demo.showNotification}>{demo.labels.notification}</Button>
                    <Button onClick={() => fourTypes.forEach(publishNotification)}>{copy.types}</Button>
                    {demo.showCatalogAction && (
                        <Button disabled={demo.pending} onClick={demo.refreshInBackground}>
                            {demo.scene === 'loading' ? demo.labels.finish : demo.labels.background}
                        </Button>
                    )}
                    {demo.catalogStatus && <Button onClick={demo.recover}>{demo.labels.recover}</Button>}
                    {demo.delayed && (
                        <>
                            <Button onClick={demo.finish}>{demo.labels.release}</Button>
                            <output>
                                {demo.labels.requests}: {demo.requests.catalog}
                            </output>
                        </>
                    )}
                    {demo.catalogStatus && <output>{demo.catalogStatus}</output>}
                </div>
                <details className={styles.clipboard}>
                    <summary>{demo.labels.extra}</summary>
                    <div className={styles.options}>
                        {extraScenes.map(scene => (
                            <Button
                                key={scene}
                                variant={scene === demo.scene ? 'primary' : 'secondary'}
                                onClick={() => demo.setScene(scene)}>
                                {demo.labels[scene]}
                            </Button>
                        ))}
                    </div>
                </details>
                {demo.view === 'settings' && <p>{demo.labels.guide[demo.scene]}</p>}
                {demo.chat && <p>{demo.labels.chatGuide}</p>}
                <details className={styles.clipboard}>
                    <summary>
                        {copy.clipboard} / {demo.labels.languageShortcut}
                    </summary>
                    <DemoClipboard locale={demo.locale} state={clipboard} />
                </details>
                <details className={styles.clipboard}>
                    <summary>{demo.labels.transitions}</summary>
                    <div className={styles.options}>
                        <Button onClick={demo.showOther} disabled={other}>
                            {demo.labels.otherPage}
                        </Button>
                        <Button onClick={demo.close} disabled={demo.view === 'closed'}>
                            {demo.labels.close}
                        </Button>
                        <Button onClick={demo.restart} disabled={demo.pending}>
                            {demo.labels.restart}
                        </Button>
                        {(demo.scene === 'accounts' ||
                            demo.scene === 'expired' ||
                            demo.scene === 'loading' ||
                            (demo.scene === 'delayedFailure' && demo.held.catalog === 'waiting')) && (
                            <Button onClick={demo.holdChange} disabled={Boolean(demo.held.change)}>
                                {demo.labels.holdChange}
                            </Button>
                        )}
                        {demo.scene === 'expired' && (
                            <Button onClick={demo.holdLogin} disabled={Boolean(demo.held.login)}>
                                {demo.labels.holdLogin}
                            </Button>
                        )}
                        {demo.scene === 'uncertain' && (
                            <Button onClick={demo.holdWrites} disabled={Boolean(demo.held.work || demo.held.rename)}>
                                {demo.labels.holdWrites}
                            </Button>
                        )}
                        {demo.scene === 'writeFailure' && (
                            <Button onClick={demo.holdWrites} disabled={Boolean(demo.held.models)}>
                                {demo.labels.holdModels}
                            </Button>
                        )}
                        <output>
                            {demo.labels.snapshots}: {demo.requests.snapshots}
                        </output>
                        <output>
                            {demo.labels.writes}: {demo.requests.writes}
                        </output>
                        <output>
                            {demo.labels.quota}: {demo.requests.quota}
                        </output>
                        <output>
                            {demo.labels.subscriptions}: {demo.subscriptions}
                        </output>
                    </div>
                    {demo.scene === 'uncertain' && <p>{demo.labels.writesGuide}</p>}
                    {demo.scene === 'writeFailure' && <p>{demo.labels.modelsGuide}</p>}
                </details>
                {(demo.held.change === 'waiting' || demo.held.check === 'waiting') && (
                    <div className={styles.options} ref={demo.responses}>
                        {demo.held.change === 'waiting' && (
                            <Button onClick={() => demo.finishReply('change')}>{demo.labels.releaseChange}</Button>
                        )}
                        {demo.held.check === 'waiting' && (
                            <>
                                <Button onClick={() => demo.finishReply('check')}>{demo.labels.completeCheck}</Button>
                                <Button onClick={() => demo.finishReply('check', true)}>{demo.labels.failCheck}</Button>
                            </>
                        )}
                    </div>
                )}
                {demo.held.work === 'waiting' && <Button onClick={() => demo.finishReply('work')}>{demo.labels.releaseWork}</Button>}
                {demo.held.rename === 'waiting' && <Button onClick={() => demo.finishReply('rename')}>{demo.labels.releaseHome}</Button>}
                {demo.held.models === 'waiting' && <Button onClick={() => demo.finishReply('models')}>{demo.labels.releaseModels}</Button>}
                {demo.scene === 'expired' && (
                    <output>
                        {demo.labels.requests}: {demo.requests.catalog}
                    </output>
                )}
                {demo.held.login === 'waiting' && <Button onClick={() => demo.finishReply('login')}>{demo.labels.releaseLogin}</Button>}
                {demo.results.length > 0 && <output>{demo.results.join(' / ')}</output>}
            </header>
            <div className={styles.stage}>
                <div className={styles.frame} data-width={demo.width} data-page={other || (demo.view === 'settings' && demo.page)}>
                    {demo.chat ? (
                        <div className={styles.chat}>
                            <label className={styles.composer} htmlFor="hub-demo-message">
                                {copy.composer}
                                <TextField id="hub-demo-message" value={demo.draft} onChange={demo.setDraft} />
                            </label>
                            {demo.route ? (
                                <ThemedSelect value={demo.route} options={demo.options} onChange={demo.setSelected} />
                            ) : (
                                <span>{demo.labels.noModel}</span>
                            )}
                            <ChatQuota
                                useTheme={useTheme}
                                directories={demo.directories}
                                sessionId="demo"
                                controller={demo.controller}
                                locale={demo.locale}
                                text={demo.text}
                            />
                        </div>
                    ) : demo.view === 'closed' ? (
                        <div className={styles.options} ref={demo.closedPanel}>
                            <Button onClick={demo.togglePage}>{demo.labels.reopen}</Button>
                            {demo.replaceable?.map(item => (
                                <Button key={item.label} disabled={Boolean(demo.replacement)} onClick={() => demo.replace(item.label)}>
                                    {item.text}
                                </Button>
                            ))}
                            {demo.replaceable && (
                                <Button onClick={demo.reopenDelayed}>{demo.page ? demo.labels.checkModels : demo.labels.checkPage}</Button>
                            )}
                        </div>
                    ) : other || demo.page ? (
                        <PluginPage title={other ? 'Logger' : 'OpenAI Hub'} icon={other ? loggerIcon : icon} locale={demo.locale}>
                            {panel}
                        </PluginPage>
                    ) : (
                        <div className={styles.models}>
                            {demo.scene === 'reference' && (
                                <DemoForm.Provider value={proxyForm}>
                                    <ProxyFooter t={proxyTranslator(demo.locale)} useTheme={useTheme} />
                                </DemoForm.Provider>
                            )}
                            {panel}
                        </div>
                    )}
                </div>
            </div>
            <NotificationHost locale={demo.locale} theme={demo.theme} writeText={clipboard.writeText} />
        </main>
    );
}
