import { cx, Spinner, ThemedSelect } from '@kalex/dsh-core';
import type React from 'react';
import type { ProjectSettings, RouterStateResponse } from '../../../shared/models/RouterModels.ts';
import styles from '../../app/routerStyles.module.scss';
import { parseNameList } from '../../utils/name-list.ts';
import type { LogNotice, ProjectNotice } from '../router/hooks/useRouterActions.ts';
import type { AuditLog } from '../router/hooks/useRouterAuditLog.ts';
import { useProjectForm } from './hooks/useProjectForm.ts';

const CATEGORIES = ['events', 'workset', 'rulesDiff', 'preflight'] as const;

export interface AuditProjectTabProps {
    data: RouterStateResponse;
    t: (key: string) => string;
    audit: AuditLog;
    copyLog: () => Promise<void>;
    clearLog: () => void;
    settings: ProjectSettings;
    updateCategory: (category: 'events' | 'preflight' | 'rulesDiff' | 'workset', checked: boolean) => void;
    updateProject: <K extends keyof ProjectSettings>(key: K, value: ProjectSettings[K]) => void;
    saveProject: (input: ProjectSettings) => Promise<void>;
    projectNotice: ProjectNotice | undefined;
    logNotice: LogNotice | undefined;
    busy: boolean;
}

export function AuditProjectTab({
    data,
    t,
    audit,
    copyLog,
    clearLog,
    settings,
    updateCategory,
    updateProject,
    saveProject,
    projectNotice,
    logNotice,
    busy
}: AuditProjectTabProps): React.JSX.Element {
    const { fields, submit } = useProjectForm(settings, saveProject, busy);
    const correction = (key: string | undefined) => key && <span className={styles.error}>{t(key)}</span>;
    return (
        <section className={cx(styles.panel, styles.auditGrid)}>
            <article className={styles.card}>
                <div className={styles.cardHeading}>
                    <div>
                        <h2>{t('log')}</h2>
                        <code className={styles.muted}>~/.dsh/agents-router/logs/&lt;project-hash&gt;-&lt;session-hash&gt;.log.md</code>
                    </div>
                    <div className={styles.actions}>
                        <button
                            className={styles.button}
                            type="button"
                            onClick={() => void copyLog()}
                            disabled={busy || audit.status !== 'ready' || !audit.text}>
                            {t('copyLog')}
                        </button>
                        <button
                            className={cx(styles.button, styles.dangerButton)}
                            type="button"
                            onClick={clearLog}
                            disabled={busy || audit.status === 'failed'}>
                            {t('deleteLog')}
                        </button>
                    </div>
                </div>
                {audit.status === 'failed' && <p className={styles.error}>{t('loadLogFailed')}</p>}
                {logNotice && (
                    <p className={logNotice === 'copied' || logNotice === 'deleted' ? styles.success : styles.error}>{t(logNotice)}</p>
                )}
                <fieldset className={styles.categories}>
                    <legend>{t('logCategories')}</legend>
                    {CATEGORIES.map(category => (
                        <label key={category}>
                            <input
                                type="checkbox"
                                checked={Boolean((settings.logCategories as Record<string, boolean>)[category])}
                                disabled={!data.globalSettings.globalLogging || !settings.projectLogging}
                                onChange={event => updateCategory(category, event.target.checked)}
                            />
                            {t(category)}
                        </label>
                    ))}
                </fieldset>
                {audit.status === 'loading' && (
                    <div className={cx(styles.log, styles.logLoading)}>
                        <Spinner size="small" /> {t('loading')}
                    </div>
                )}
                {audit.status === 'ready' && <pre className={styles.log}>{audit.text || t('emptyLog')}</pre>}
            </article>
            <article className={styles.card}>
                <h2>{t('projectSettings')}</h2>
                <p className={styles.muted}>
                    {t('projectRoot')}: <code>{data.projectRoot ?? t('unknownProjectRoot')}</code>
                </p>
                <p className={styles.muted}>
                    {t('resolvedInstructionsRoot')}: <code>{data.resolvedInstructionsRoot ?? t('unknownProjectRoot')}</code>
                </p>
                <p className={styles.muted}>
                    {t('discoveredRules')}: {data.rules.length}; {t('activeRules')}: {data.rules.filter(rule => rule.selected).length}
                </p>
                <form className={styles.form} noValidate onSubmit={submit}>
                    <div className={styles.formField}>
                        <span>{t('discoveryMode')}</span>
                        <small>{t('discoveryModeHint')}</small>
                        <ThemedSelect
                            fullWidth
                            value={settings.discoveryMode ?? 'merge'}
                            onChange={value => updateProject('discoveryMode', value)}
                            options={[
                                { value: 'strict', label: t('discoveryStrict') },
                                { value: 'fallback', label: t('discoveryFallback') },
                                { value: 'merge', label: t('discoveryMerge') }
                            ]}
                        />
                    </div>
                    <label>
                        {t('instructionsRoot')}
                        <input
                            name="instructionsRoot"
                            value={settings.instructionsRoot}
                            onChange={event => updateProject('instructionsRoot', event.target.value)}
                        />
                        {correction(fields.instructionsRoot)}
                    </label>
                    <div className={styles.grid}>
                        <label>
                            {t('rulesFolder')}
                            <input
                                name="rulesFolder"
                                value={settings.rulesFolder}
                                onChange={event => updateProject('rulesFolder', event.target.value)}
                            />
                            {correction(fields.rulesFolder)}
                        </label>
                        <label>
                            {t('skillsFolder')}
                            <input
                                name="skillsFolder"
                                value={settings.skillsFolder}
                                onChange={event => updateProject('skillsFolder', event.target.value)}
                            />
                            {correction(fields.skillsFolder)}
                        </label>
                    </div>
                    <div className={styles.grid}>
                        <label>
                            {t('mainFile')}
                            <input
                                name="mainFile"
                                value={settings.mainFile}
                                onChange={event => updateProject('mainFile', event.target.value)}
                            />
                            {correction(fields.mainFile)}
                        </label>
                        <label>
                            {t('softBudget')}
                            <input
                                name="tokenBudget"
                                type="number"
                                min="1"
                                step="1"
                                value={settings.tokenBudget}
                                onChange={event => updateProject('tokenBudget', Number(event.target.value))}
                            />
                            {correction(fields.tokenBudget)}
                        </label>
                    </div>
                    <label className={styles.check}>
                        <input
                            type="checkbox"
                            checked={settings.projectLogging}
                            disabled={!data.globalSettings.globalLogging}
                            onChange={event => updateProject('projectLogging', event.target.checked)}
                        />
                        {t('projectLogging')}
                    </label>
                    <fieldset className={styles.categories}>
                        <legend>{t('instructionRedirection')}</legend>
                        <p className={styles.muted}>{t('instructionRedirectionHint')}</p>
                        <label className={styles.check}>
                            <input
                                type="checkbox"
                                checked={settings.redirectRootInstructionFiles}
                                onChange={event => updateProject('redirectRootInstructionFiles', event.target.checked)}
                            />
                            {t('redirectRootInstructionFiles')}
                        </label>
                        <label>
                            {t('rootInstructionFileNames')}
                            <textarea
                                name="rootInstructionFileNames"
                                rows={3}
                                value={settings.rootInstructionFileNames.join('\n')}
                                onChange={event => updateProject('rootInstructionFileNames', parseNameList(event.target.value))}
                            />
                            {correction(fields.rootInstructionFileNames)}
                        </label>
                        <label className={styles.check}>
                            <input
                                type="checkbox"
                                checked={settings.redirectInstructionDirectories}
                                onChange={event => updateProject('redirectInstructionDirectories', event.target.checked)}
                            />
                            {t('redirectInstructionDirectories')}
                        </label>
                        <label>
                            {t('instructionDirectoryNames')}
                            <textarea
                                name="instructionDirectoryNames"
                                rows={3}
                                value={settings.instructionDirectoryNames.join('\n')}
                                onChange={event => updateProject('instructionDirectoryNames', parseNameList(event.target.value))}
                            />
                            {correction(fields.instructionDirectoryNames)}
                        </label>
                    </fieldset>
                    <p className={styles.muted}>{data.globalSettings.globalLogging ? t('loggingEnabled') : t('globalDisabled')}</p>
                    <p className={cx(styles.projectStatus, projectNotice === 'saved' ? styles.success : styles.error)}>
                        {projectNotice && t(projectNotice)}
                    </p>
                    <button className={styles.button} disabled={busy} type="submit">
                        {t('saveProject')}
                    </button>
                </form>
            </article>
        </section>
    );
}
