import { cx, type DshActiveLocale, type DshLocalizedSlotProps, Spinner } from '@kalex/dsh-core';
import type React from 'react';
import { useRef, useState } from 'react';
import { AuditProjectTab } from '../features/audit-project/AuditProjectTab.tsx';
import { CatalogTab } from '../features/catalog/CatalogTab.tsx';
import { DiagnosticsTab } from '../features/diagnostics/DiagnosticsTab.tsx';
import { GlobalSettingsDialog } from '../features/global-settings/GlobalSettingsDialog.tsx';
import { useSettingsDialog } from '../features/global-settings/hooks/useSettingsDialog.ts';
import { RouterHeader } from '../features/header/RouterHeader.tsx';
import { KpiStrip } from '../features/memory-workset/KpiStrip.tsx';
import { MemoryWorksetTab } from '../features/memory-workset/MemoryWorksetTab.tsx';
import { useRouterActions } from '../features/router/hooks/useRouterActions.ts';
import { useRouterAuditLog } from '../features/router/hooks/useRouterAuditLog.ts';
import { useRouterData } from '../features/router/hooks/useRouterData.ts';
import { useRouterPolling } from '../features/router/hooks/useRouterPolling.ts';
import { useRouterVisibility } from '../features/router/hooks/useRouterVisibility.ts';
import { useEffectiveTheme } from '../theme/useEffectiveTheme.ts';
import styles from './routerStyles.module.scss';

const TAB_KEYS = ['memory', 'catalog', 'diagnostics', 'auditProject'] as const;

export interface RouterViewProps extends DshLocalizedSlotProps {
    sessionId: string;
    locale: DshActiveLocale;
}

export function RouterView({ sessionId, t, locale }: RouterViewProps): React.JSX.Element {
    const rootRef = useRef<HTMLElement | null>(null);
    const [tab, setTab] = useState<'memory' | 'catalog' | 'diagnostics' | 'auditProject'>('memory');
    const [filter, setFilter] = useState<'all' | 'active' | 'skipped'>('all');
    const { data, settings, setSettings, error, setError, busy, notice, setNotice, slowPoll, points, reload, post, run } =
        useRouterData(sessionId);
    const dialog = useSettingsDialog();
    const hostVisible = useRouterVisibility(rootRef);
    const { auditText, setAuditText } = useRouterAuditLog(
        sessionId,
        tab === 'auditProject' && Boolean(data?.globalSettings?.globalLogging),
        setError
    );
    const actions = useRouterActions({ settings, setSettings, post, run, auditText, setAuditText, setError, setNotice });
    const pollInterval = data?.globalSettings?.pollingIntervalMs ?? 3000;
    const pollActive = tab === 'memory' && hostVisible;
    const effectiveTheme = useEffectiveTheme(dialog.editor?.settings?.theme ?? data?.globalSettings?.theme, rootRef);
    useRouterPolling(pollActive, pollInterval, reload);

    if (!data || !settings) {
        const inactiveSession = error.includes('session is not active in this DSH process');
        return (
            <main ref={rootRef} className={cx('ar-root', styles.root)} data-theme={effectiveTheme}>
                <h2>{t('router')}</h2>
                {error ? (
                    <>
                        <p>{inactiveSession ? t('inactiveSession') : `${t('routerLoadFailed')}: ${error}`}</p>
                        {inactiveSession ? (
                            <button
                                type="button"
                                className={styles.button}
                                disabled={busy}
                                onClick={() =>
                                    void run(async () => {
                                        await post('reinitialize');
                                    })
                                }>
                                {busy ? t('loading') : t('reloadRouter')}
                            </button>
                        ) : null}
                    </>
                ) : (
                    <Spinner />
                )}
            </main>
        );
    }

    const activeRules = data.rules.filter(rule => rule.selected);
    const matched = activeRules.filter(rule => !rule.appliesTo.includes('always'));
    const always = activeRules.filter(rule => rule.appliesTo.includes('always'));
    const lastPoint = points.at(-1)?.tokens ?? data.metrics.estimatedTokens;
    const percent = data.metrics.tokenBudget ? (lastPoint / data.metrics.tokenBudget) * 100 : 0;

    return (
        <main ref={rootRef} className={cx('ar-root', styles.root)} data-theme={effectiveTheme}>
            <div className={styles.viewport}>
                <RouterHeader
                    data={data}
                    t={t}
                    pollActive={pollActive}
                    slowPoll={slowPoll}
                    pollInterval={pollInterval}
                    busy={busy}
                    run={run}
                    post={post}
                    onSettings={dialog.show}
                />
                {error ? <p className={styles.error}>{error}</p> : null}
                {data.auditWarning ? <p className={styles.warning}>{data.auditWarning}</p> : null}
                <KpiStrip data={data} t={t} lastPoint={lastPoint} percent={percent} locale={locale} />
                <div className={styles.tabs}>
                    {TAB_KEYS.map((key, index) => (
                        <button
                            key={key}
                            type="button"
                            className={cx(styles.tabButton, tab === key && styles.selected)}
                            onClick={() => setTab(key)}>
                            {t(key)}
                            {index === 1
                                ? ` (${data.rules.length.toLocaleString(locale)})`
                                : index === 2
                                  ? ` (${data.diagnostics.length.toLocaleString(locale)})`
                                  : ''}
                        </button>
                    ))}
                </div>

                {tab === 'memory' ? (
                    <MemoryWorksetTab
                        data={data}
                        t={t}
                        points={points}
                        locale={locale}
                        path={actions.path}
                        setPath={actions.setPath}
                        openFile={actions.openFile}
                        addPath={actions.addPath}
                        busy={busy}
                        run={run}
                        post={post}
                        activeRules={activeRules}
                        matched={matched}
                        always={always}
                    />
                ) : null}

                {tab === 'catalog' ? (
                    <CatalogTab data={data} t={t} locale={locale} filter={filter} setFilter={setFilter} openFile={actions.openFile} />
                ) : null}

                {tab === 'diagnostics' ? (
                    <DiagnosticsTab
                        data={data}
                        t={t}
                        inspect={actions.inspect}
                        inspectPath={actions.inspectPath}
                        setInspectPath={actions.setInspectPath}
                        busy={busy}
                        diagnosis={actions.diagnosis}
                    />
                ) : null}

                {tab === 'auditProject' ? (
                    <AuditProjectTab
                        data={data}
                        t={t}
                        auditText={auditText}
                        copyLog={() => actions.copyLog(t('copied'))}
                        clearLog={() => actions.clearLog(t('deleted'))}
                        settings={settings}
                        updateCategory={actions.updateCategory}
                        updateProject={actions.updateProject}
                        saveProject={event => actions.saveProject(event, t('saved'))}
                        notice={notice}
                        busy={busy}
                    />
                ) : null}
            </div>
            <GlobalSettingsDialog dialog={dialog} t={t} />
        </main>
    );
}
