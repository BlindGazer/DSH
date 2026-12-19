import { Button } from '@kalex/dsh-core';
import type React from 'react';
import type { DiagnosisData, RouterStateResponse } from '../../../shared/models/RouterModels.ts';
import styles from '../../app/routerStyles.module.scss';

export interface DiagnosticsTabProps {
    data: RouterStateResponse;
    t: (key: string) => string;
    inspect: (event: React.FormEvent) => void;
    inspectPath: string;
    setInspectPath: (path: string) => void;
    busy: boolean;
    diagnosis?: DiagnosisData | undefined;
}

export function DiagnosticsTab({ data, t, inspect, inspectPath, setInspectPath, busy, diagnosis }: DiagnosticsTabProps): React.JSX.Element {
    return (
        <section className={styles.panel}>
            <article className={styles.card}>
                <h2>
                    {t('warnings')} ({data.diagnostics.length})
                </h2>
                {data.diagnostics.length ? (
                    <ul className={styles.list}>
                        {data.diagnostics.map(item => (
                            <li key={item.key}>
                                <span
                                    className={
                                        item.level === 'error' ? styles.error : item.level === 'warning' ? styles.warning : undefined
                                    }>
                                    <code>{item.code}</code> {item.path}:{' '}
                                    {item.code === 'instructions-root-unavailable' || item.code === 'instruction-file-missing'
                                        ? t(item.code)
                                        : item.message}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className={styles.muted}>{t('noWarnings')}</p>
                )}
            </article>
            <article className={styles.card}>
                <h2>{t('inspect')}</h2>
                <form className={styles.inline} onSubmit={inspect}>
                    <input
                        placeholder={t('inspectPlaceholder')}
                        value={inspectPath}
                        onChange={event => setInspectPath(event.target.value)}
                    />
                    <Button className={styles.button ?? ''} disabled={busy} type="submit">
                        {t('check')}
                    </Button>
                </form>
                {diagnosis?.note ? <p className={styles.muted}>{diagnosis.note}</p> : null}
                {diagnosis?.results?.map(row => (
                    <div className={styles.grid} key={row.path}>
                        <article className={styles.subcard}>
                            <h3>{t('connected')}</h3>
                            {row.rules
                                .filter(rule => rule.applies)
                                .map(rule => (
                                    <p key={rule.source}>
                                        <code>{rule.source}</code>
                                        <small>{rule.reason}</small>
                                    </p>
                                ))}
                        </article>
                        <article className={styles.subcard}>
                            <h3>{t('skippedRules')}</h3>
                            {row.rules
                                .filter(rule => !rule.applies)
                                .map(rule => (
                                    <p key={rule.source}>
                                        <code>{rule.source}</code>
                                        <small>{rule.reason}</small>
                                    </p>
                                ))}
                        </article>
                    </div>
                ))}
            </article>
            <article className={styles.card}>
                <details>
                    <summary>{t('coverage')}</summary>
                    <ul className={styles.list}>
                        {data.coverage?.map((item: { tool: string; pathField: string; coverage: string }) => (
                            <li key={item.tool}>
                                <code>{item.tool}</code>
                                <span>
                                    {item.pathField}: {item.coverage}
                                </span>
                            </li>
                        ))}
                    </ul>
                </details>
            </article>
        </section>
    );
}
