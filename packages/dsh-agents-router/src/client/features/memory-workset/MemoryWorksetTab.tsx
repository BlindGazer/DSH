import { cx, type DshActiveLocale } from '@kalex/dsh-core';
import type React from 'react';
import type { DiscoveredRuleWithState, RouterPostBody, RouterStateResponse } from '../../../shared/models/RouterModels.ts';
import styles from '../../app/routerStyles.module.scss';
import { RuleRow } from '../../components/common/RuleRow.tsx';
import { ContextBar, TokenChart } from './ContextCharts.tsx';

export interface MemoryWorksetTabProps {
    data: RouterStateResponse;
    t: (key: string) => string;
    points: Array<{ timestamp: number; tokens: number }>;
    locale: DshActiveLocale;
    path: string;
    setPath: (value: string) => void;
    openFile: (filePath: string) => Promise<void>;
    addPath: (event: React.FormEvent) => void;
    busy: boolean;
    run: (action: () => Promise<void>) => Promise<void>;
    post: <T = void>(route: string, body?: RouterPostBody) => Promise<T>;
    activeRules: DiscoveredRuleWithState[];
    matched: DiscoveredRuleWithState[];
    always: DiscoveredRuleWithState[];
}

export function MemoryWorksetTab({
    data,
    t,
    points,
    locale,
    path,
    setPath,
    openFile,
    addPath,
    busy,
    run,
    post,
    activeRules,
    matched,
    always
}: MemoryWorksetTabProps): React.JSX.Element {
    return (
        <section className={styles.panel}>
            <div className={cx(styles.grid, styles.gridWide)}>
                <article className={styles.card}>
                    <div className={styles.cardHeading}>
                        <h2>{t('contextStructure')}</h2>
                        <span className={styles.muted}>
                            {t('currentSet')}: {(data.metrics.uniqueCurrentSetCharacters ?? 0).toLocaleString(locale)} {t('chars')}
                        </span>
                    </div>
                    <ContextBar data={data} t={t} locale={locale} />
                    <div className={styles.footnote}>
                        {t('visibleHistory')}: {(data.metrics.visibleKnownPluginCharacters ?? 0).toLocaleString(locale)} {t('chars')}
                    </div>
                </article>
                <article className={styles.card}>
                    <div className={styles.cardHeading}>
                        <h2>{t('tokenTrend')}</h2>
                        <span className={styles.pill}>
                            {t('budget')}: {data.metrics.tokenBudget.toLocaleString(locale)}
                        </span>
                    </div>
                    <TokenChart points={points} locale={locale} t={t} budget={data.metrics.tokenBudget} />
                </article>
            </div>
            <div className={cx(styles.grid, styles.gridWorkset)}>
                <article className={styles.card}>
                    <h2>{t('workset')}</h2>
                    <form className={styles.inline} onSubmit={addPath}>
                        <input placeholder="src/front/components/File.ts" value={path} onChange={event => setPath(event.target.value)} />
                        <button className={styles.button} disabled={busy || !data.canReset} type="submit">
                            {t('add')}
                        </button>
                    </form>
                    {data.activePaths?.length ? (
                        <ul className={styles.list}>
                            {data.activePaths.map(item => (
                                <li className={styles.worksetItem} key={item}>
                                    <code className={styles.worksetPath}>{item}</code>
                                    <button
                                        className={styles.button}
                                        type="button"
                                        disabled={busy || !data.canReset}
                                        onClick={() => void run(() => post('workset', { action: 'release', path: item }).then(() => {}))}>
                                        {t('release')}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className={styles.muted}>{t('noPaths')}</p>
                    )}
                </article>
                <article className={styles.card}>
                    <h2>
                        {t('matchedRules')} ({activeRules.length})
                    </h2>
                    <div className={styles.list}>
                        {matched.map(rule => (
                            <RuleRow key={rule.source} rule={rule} sessionId={data.sessionId} openFile={openFile} t={t} locale={locale} />
                        ))}
                    </div>
                    <details className={styles.subcard}>
                        <summary>
                            {t('alwaysRules')} ({always.length})
                        </summary>
                        <div className={styles.list}>
                            {always.map(rule => (
                                <RuleRow
                                    key={rule.source}
                                    rule={rule}
                                    sessionId={data.sessionId}
                                    openFile={openFile}
                                    t={t}
                                    locale={locale}
                                />
                            ))}
                        </div>
                    </details>
                </article>
            </div>
        </section>
    );
}
