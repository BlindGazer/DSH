import { Button, ThemedSelect } from '@kalex/dsh-core';
import type React from 'react';
import type { ProjectSettings, RouterStateResponse } from '../../../shared/models/RouterModels.ts';
import { parseNameList } from '../../utils/name-list.ts';

const CATEGORIES = ['events', 'workset', 'rulesDiff', 'preflight'] as const;

export interface AuditProjectTabProps {
    data: RouterStateResponse;
    t: (key: string) => string;
    auditText: string;
    copyLog: () => Promise<void>;
    clearLog: () => void;
    settings: ProjectSettings;
    updateCategory: (category: 'events' | 'preflight' | 'rulesDiff' | 'workset', checked: boolean) => void;
    updateProject: <K extends keyof ProjectSettings>(key: K, value: ProjectSettings[K]) => void;
    saveProject: (event: React.FormEvent) => Promise<void>;
    cancelProject: () => void;
    notice: string;
    busy: boolean;
}

export function AuditProjectTab({
    data,
    t,
    auditText,
    copyLog,
    clearLog,
    settings,
    updateCategory,
    updateProject,
    saveProject,
    cancelProject,
    notice,
    busy
}: AuditProjectTabProps): React.JSX.Element {
    return (
        <section className="ar-panel ar-audit-grid">
            <article className="ar-card">
                <div className="ar-card-heading">
                    <div>
                        <h2>{t('log')}</h2>
                        <code className="ar-muted">~/.dsh/agents-router/logs/&lt;project-hash&gt;-&lt;session-hash&gt;.log.md</code>
                    </div>
                    <div className="ar-actions">
                        <button className="ar-btn" type="button" onClick={() => void copyLog()} disabled={!auditText}>
                            {t('copyLog')}
                        </button>
                        <button className="ar-btn danger" type="button" onClick={clearLog}>
                            {t('deleteLog')}
                        </button>
                    </div>
                </div>
                <fieldset className="ar-categories">
                    <legend>{t('logCategories')}</legend>
                    {CATEGORIES.map(category => (
                        <label key={category}>
                            <input
                                type="checkbox"
                                checked={Boolean((settings.logCategories as Record<string, boolean>)[category])}
                                disabled={busy || !data.globalSettings.globalLogging || !settings.projectLogging}
                                onChange={event => updateCategory(category, event.target.checked)}
                            />
                            {t(category)}
                        </label>
                    ))}
                </fieldset>
                <pre className="ar-log">{auditText || t('emptyLog')}</pre>
            </article>
            <article className="ar-card">
                <h2>{t('projectSettings')}</h2>
                <div className="ar-root-status ar-muted">
                    <p>
                        {t('projectRoot')}: <code>{data.workspaceRoot}</code>
                    </p>
                    <p>
                        {t('savedResolverMode')}: {t(data.resolverMode === 'absolute' ? 'resolverAbsolute' : 'resolverRelative')}
                    </p>
                    <p>
                        {t('configuredInstructionsRoot')}: <code>{data.instructionsRoot}</code>
                    </p>
                    <p>
                        {t('resolvedInstructionsRoot')}: <code>{data.resolvedInstructionsRoot ?? t('unknownProjectRoot')}</code>
                    </p>
                </div>
                <p className="ar-muted">
                    {t('discoveredRules')}: {data.rules.length}; {t('activeRules')}: {data.rules.filter(rule => rule.selected).length}
                </p>
                <form className="ar-form" onSubmit={saveProject}>
                    <div className="ar-form-field">
                        <span>{t('resolverMode')}</span>
                        <ThemedSelect
                            fullWidth
                            value={settings.resolverMode}
                            disabled={busy}
                            onChange={value => updateProject('resolverMode', value)}
                            options={[
                                { value: 'relative', label: t('resolverRelative') },
                                { value: 'absolute', label: t('resolverAbsolute') }
                            ]}
                        />
                    </div>
                    <div className="ar-form-field">
                        <span>{t('discoveryMode')}</span>
                        <small>{t('discoveryModeHint')}</small>
                        <ThemedSelect
                            fullWidth
                            value={settings.discoveryMode ?? 'merge'}
                            disabled={busy}
                            onChange={value => updateProject('discoveryMode', value)}
                            options={[
                                { value: 'strict', label: t('discoveryStrict') },
                                ...(settings.resolverMode === 'relative'
                                    ? [{ value: 'fallback' as const, label: t('discoveryFallback') }]
                                    : []),
                                { value: 'merge', label: t('discoveryMerge') }
                            ]}
                        />
                    </div>
                    <label>
                        {t('instructionsRoot')}
                        <input
                            disabled={busy}
                            value={settings.instructionsRoot}
                            onChange={event => updateProject('instructionsRoot', event.target.value)}
                        />
                    </label>
                    <small>{t(settings.resolverMode === 'absolute' ? 'absoluteRootHint' : 'relativeRootHint')}</small>
                    <small>{t('rootMappingHint')}</small>
                    <div className="ar-grid">
                        <label>
                            {t('rulesFolder')}
                            <input
                                disabled={busy}
                                value={settings.rulesFolder}
                                onChange={event => updateProject('rulesFolder', event.target.value)}
                            />
                        </label>
                        <label>
                            {t('skillsFolder')}
                            <input
                                disabled={busy}
                                value={settings.skillsFolder}
                                onChange={event => updateProject('skillsFolder', event.target.value)}
                            />
                        </label>
                    </div>
                    <div className="ar-grid">
                        <label>
                            {t('mainFile')}
                            <input
                                disabled={busy}
                                value={settings.mainFile}
                                onChange={event => updateProject('mainFile', event.target.value)}
                            />
                        </label>
                        <label>
                            {t('softBudget')}
                            <input
                                disabled={busy}
                                type="number"
                                min="1"
                                step="1"
                                value={settings.tokenBudget}
                                onChange={event => updateProject('tokenBudget', Number(event.target.value))}
                            />
                        </label>
                    </div>
                    <label className="ar-check">
                        <input
                            type="checkbox"
                            checked={settings.projectLogging}
                            disabled={busy || !data.globalSettings.globalLogging}
                            onChange={event => updateProject('projectLogging', event.target.checked)}
                        />
                        {t('projectLogging')}
                    </label>
                    <fieldset className="ar-categories ar-instruction-isolation" disabled={busy}>
                        <legend>{t('instructionRedirection')}</legend>
                        <p className="ar-muted">{t('instructionRedirectionHint')}</p>
                        <label className="ar-check">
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
                                rows={3}
                                value={settings.rootInstructionFileNames.join('\n')}
                                onChange={event => updateProject('rootInstructionFileNames', parseNameList(event.target.value))}
                            />
                        </label>
                        <label className="ar-check">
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
                                rows={3}
                                value={settings.instructionDirectoryNames.join('\n')}
                                onChange={event => updateProject('instructionDirectoryNames', parseNameList(event.target.value))}
                            />
                        </label>
                    </fieldset>
                    <p className="ar-muted">{data.globalSettings.globalLogging ? t('loggingEnabled') : t('globalDisabled')}</p>
                    <div className="ar-actions">
                        <Button variant="primary" disabled={busy} type="submit">
                            {t('saveProject')}
                        </Button>
                        <Button disabled={busy || JSON.stringify(settings) === JSON.stringify(data.settings)} onClick={cancelProject}>
                            {t('cancelProject')}
                        </Button>
                    </div>
                </form>
                {notice ? <p className="ar-success">{notice}</p> : null}
            </article>
        </section>
    );
}
