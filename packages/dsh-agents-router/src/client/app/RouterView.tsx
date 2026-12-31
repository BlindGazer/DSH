import { Button, cx, type DshActiveLocale, type DshLocalizedSlotProps, Spinner } from '@kalex/dsh-core';
import type React from 'react';
import { useState } from 'react';
import { AuditProjectTab } from '../features/audit-project/AuditProjectTab.tsx';
import { CatalogTab } from '../features/catalog/CatalogTab.tsx';
import { DiagnosticsTab } from '../features/diagnostics/DiagnosticsTab.tsx';
import { GlobalSettingsDialog } from '../features/global-settings/GlobalSettingsDialog.tsx';
import { useSettingsDialog } from '../features/global-settings/hooks/useSettingsDialog.ts';
import { useSettingsFocus } from '../features/global-settings/hooks/useSettingsFocus.ts';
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
    const [tab, setTab] = useState<'memory' | 'catalog' | 'diagnostics' | 'auditProject'>('memory');
    const [filter, setFilter] = useState<'all' | 'active' | 'skipped'>('all');
    const {
        data,
        settings,
        setDraft,
        confirmProject,
        readError,
        actionError,
        openFile,
        busy,
        slowPoll,
        points,
        startPolling,
        reload,
        post,
        run,
        retry,
        retrying
    } = useRouterData(sessionId);
    const { section: rootRef, remember, retryRef } = useSettingsFocus(retrying || busy, data ? 'panel' : 'retry');
    const dialog = useSettingsDialog();
    const hostVisible = useRouterVisibility(rootRef);
    const { audit, discardAudit } = useRouterAuditLog(sessionId, tab === 'auditProject' && Boolean(data?.globalSettings?.globalLogging));
    const actions = useRouterActions({
        settings,
        setDraft,
        confirmProject,
        post,
        run,
        auditText: audit.status === 'ready' ? audit.text : '',
        discardAudit
    });
    const pollInterval = data?.globalSettings?.pollingIntervalMs ?? 3000;
    const pollActive = tab === 'memory' && hostVisible;
    const effectiveTheme = useEffectiveTheme(dialog.editor?.settings?.theme ?? data?.globalSettings?.theme, rootRef);
    useRouterPolling(pollActive, startPolling, reload);

    const message = (key: string) => (key.startsWith('HTTP ') ? key : t(key));
    const actionFailure = actionError && actionError !== readError ? <p className={styles.error}>{message(actionError)}</p> : null;
    if (!data || !settings) {
        const inactiveSession = readError === 'inactiveSession';
        return (
            <main ref={rootRef} className={cx('ar-root', styles.root)} data-theme={effectiveTheme}>
                <h2>{t('router')}</h2>
                {retrying ? (
                    <Button disabled>
                        <Spinner size="small" /> {t('loading')}
                    </Button>
                ) : readError ? (
                    <div ref={retryRef}>
                        <p>{readError.startsWith('HTTP ') ? `${t('routerLoadFailed')}: ${readError}` : message(readError)}</p>
                        {actionFailure}
                        <Button
                            onClick={() => {
                                remember('retry');
                                retry();
                            }}>
                            {t(inactiveSession ? 'reloadRouter' : 'retry')}
                        </Button>
                    </div>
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
                    pollActive={pollActive === true}
                    slowPoll={slowPoll}
                    pollInterval={pollInterval}
                    busy={busy}
                    run={run}
                    post={post}
                    onSettings={dialog.show}
                />
                {readError ? <p className={styles.error}>{message(readError)}</p> : null}
                {actionFailure}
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
                        openFile={openFile}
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
                    <CatalogTab data={data} t={t} locale={locale} filter={filter} setFilter={setFilter} openFile={openFile} />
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
                        audit={audit}
                        copyLog={actions.copyLog}
                        clearLog={actions.clearLog}
                        settings={settings}
                        updateCategory={actions.updateCategory}
                        updateProject={actions.updateProject}
                        saveProject={actions.saveProject}
                        projectNotice={actions.projectNotice}
                        logNotice={actions.logNotice}
                        busy={busy}
                    />
                ) : null}
            </div>
            <GlobalSettingsDialog dialog={dialog} t={t} />
        </main>
    );
}
