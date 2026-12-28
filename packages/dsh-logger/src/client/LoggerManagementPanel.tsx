import { Button, IconButton, Modal, RefreshIcon, SwitchControl, TextField, ThemedSelect, Tooltip } from '@kalex/dsh-core';
import type { LogLevel } from '@kalex/dsh-logger-core';
import { type LoggerText, loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { DEFAULT_LEVEL, DEFAULT_MAX_FILE_BYTES, type LoggerConfig, type LoggerPolicy } from '../shared/index.ts';
import type { LoggerPathPreview } from '../shared/remote.ts';
import styles from './LoggerManagementPanel.module.scss';
import { LoggerSanitizerRules } from './LoggerSanitizerRules.tsx';
import { useLoggerPanel } from './useLoggerPanel.ts';

export interface LoggerManagementPanelProps {
    readonly config: LoggerConfig;
    readonly savedConfig?: LoggerConfig;
    readonly resolvedPath?: string;
    readonly text?: LoggerText;
    readonly packageNames?: readonly string[];
    readonly onChange: (config: LoggerConfig) => void;
    readonly onSave?: (config: LoggerConfig) => void;
    readonly onReload?: () => void;
    readonly busy?: boolean;
    readonly loading?: boolean;
    readonly onPathChange?: (path: string) => boolean;
    readonly pathSummary?: { readonly controlled: number; readonly unknown: number };
    readonly onPreviewPath?: (path: string) => void;
    readonly pathPreview?: LoggerPathPreview;
    readonly pathError?: string;
    readonly pathPreviewStatus?: 'idle' | 'loading' | 'ready' | 'error';
    readonly previewDraft?: string;
}
export function LoggerManagementPanel(props: LoggerManagementPanelProps): React.JSX.Element {
    const text: LoggerText = props.text ?? (key => loggerDictionaries.en[key]);
    const state = useLoggerPanel(props);
    const globalSwitchId = `enabled-${state.limitId}`;
    const level = props.config.level ?? DEFAULT_LEVEL;
    const limit = state.limitText(state.limitId, props.config.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES);
    const levelOptions = (['debug', 'info', 'warn', 'error'] as const).map(value => ({
        value,
        label: text(value === 'error' ? 'levelError' : value)
    }));
    const setPlugin = (name: string, policy: LoggerPolicy): void =>
        props.onChange({ ...props.config, plugins: { ...props.config.plugins, [name]: policy } });
    const names = props.packageNames ?? Object.keys(props.config.plugins ?? {});
    const query = state.search.trim().toLowerCase();
    const visible = names.filter(name => name.toLowerCase().includes(query));
    return (
        <form
            className={styles.panel}
            noValidate
            onBlur={event => {
                if (event.target.id === state.pathId) state.normalizePath();
            }}
            onSubmit={event => {
                event.preventDefault();
                state.submit();
            }}>
            <div className={styles.body}>
                <section>
                    <div className={styles.row}>
                        <h2>
                            <label htmlFor={globalSwitchId}>{text('globalSettings')}</label>
                        </h2>
                        <Tooltip triggerElement="span" content={text('globalGate')} side="bottom" align="end">
                            <SwitchControl
                                id={globalSwitchId}
                                checked={props.config.enabled}
                                onChange={enabled => props.onChange({ ...props.config, enabled })}
                            />
                        </Tooltip>
                    </div>
                    <div className={styles.grid}>
                        <div className={styles.field}>
                            <label htmlFor={`level-${state.limitId}`}>{text('defaultLevel')}</label>
                            <ThemedSelect<LogLevel>
                                id={`level-${state.limitId}`}
                                value={level}
                                fullWidth
                                options={levelOptions}
                                onChange={value => props.onChange({ ...props.config, level: value })}
                            />
                        </div>
                        <div className={styles.field}>
                            <label htmlFor={state.limitId}>{text('maxFileMiB')}</label>
                            <TextField
                                className={styles.input}
                                type="number"
                                id={state.limitId}
                                error={state.invalidLimit(props.config.maxFileBytes) ? text('limitError') : undefined}
                                value={limit}
                                onChange={value => props.onChange({ ...props.config, maxFileBytes: state.editLimit(state.limitId, value) })}
                            />
                            <small>{text('fileLimitHelp')}</small>
                        </div>
                    </div>
                    <div className={styles.field}>
                        <label htmlFor={state.pathId}>{text('pathLabel')}</label>
                        <TextField
                            className={styles.input}
                            id={state.pathId}
                            error={state.pathError}
                            value={state.pathDraft}
                            onChange={state.setPathDraft}
                        />
                        {state.checkingPath ? <small>{text('previewLoading')}</small> : null}
                        {props.resolvedPath ? (
                            <small>
                                {text('path')}: <code>{props.resolvedPath}</code>
                            </small>
                        ) : null}
                    </div>
                    <LoggerSanitizerRules
                        scope={state.limitId}
                        validate={state.validateRules}
                        rules={props.config.sanitizer}
                        isGlobal
                        text={text}
                        onChange={sanitizer => {
                            const { sanitizer: _removed, ...rest } = props.config;
                            props.onChange(sanitizer ? { ...rest, sanitizer } : rest);
                        }}
                    />
                </section>
                <section>
                    <h2>{text('connectedPlugins')}</h2>
                    <p className={styles.muted}>
                        {names.length} {text('connected')}, {names.filter(name => props.config.plugins?.[name]?.enabled !== false).length}{' '}
                        {text('enabledCount')}
                    </p>
                    {!props.config.enabled ? <p className={styles.muted}>{text('globalDisabled')}</p> : null}
                    <div className={styles.field}>
                        <label htmlFor={`search-${state.pathId}`}>{text('search')}</label>
                        <TextField id={`search-${state.pathId}`} className={styles.input} value={state.search} onChange={state.setSearch} />
                    </div>
                    {visible.map(name => {
                        const policy = props.config.plugins?.[name] ?? { enabled: true };
                        const expanded = state.expanded.includes(name);
                        const limitId = state.pluginLimitId(name);
                        const switchId = `enabled-${limitId}`;
                        const pluginLimit = state.limitText(limitId, policy.maxFileBytes);
                        const overrides: string[] = [];
                        if (policy.level !== undefined) {
                            overrides.push(levelOptions.find(option => option.value === policy.level)?.label ?? policy.level);
                        }
                        if (policy.maxFileBytes !== undefined) {
                            overrides.push(`${pluginLimit} ${text('mib')}`);
                        }
                        if (policy.sanitizer?.keys?.some(key => key.trim()) || policy.sanitizer?.paths?.some(path => path.trim())) {
                            overrides.push(text('sanitizer'));
                        }
                        return (
                            <article className={styles.plugin} key={name}>
                                <header className={styles.pluginHeader}>
                                    <h3 title={name}>
                                        <label htmlFor={switchId}>
                                            <code>{name}</code>
                                        </label>
                                    </h3>
                                    <div className={styles.pluginControls}>
                                        <SwitchControl
                                            id={switchId}
                                            checked={policy.enabled}
                                            onChange={enabled => setPlugin(name, { ...policy, enabled })}
                                        />
                                        <IconButton
                                            variant="neutral"
                                            tooltip={`${text(expanded ? 'collapse' : 'configure')} ${name}`}
                                            onClick={() => state.toggle(name)}>
                                            <svg
                                                width={14}
                                                height={14}
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round">
                                                <path d={expanded ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
                                            </svg>
                                        </IconButton>
                                    </div>
                                </header>
                                {overrides.length > 0 ? (
                                    <p className={styles.summary}>
                                        {text('overridden')}: {overrides.join(', ')}
                                    </p>
                                ) : null}
                                {expanded ? (
                                    <div className={styles.pluginBody}>
                                        <div className={styles.grid}>
                                            <div className={styles.field}>
                                                <label htmlFor={`level-${limitId}`}>{text('level')}</label>
                                                <ThemedSelect<LogLevel | 'inherit'>
                                                    id={`level-${limitId}`}
                                                    value={policy.level ?? 'inherit'}
                                                    fullWidth
                                                    options={[
                                                        {
                                                            value: 'inherit',
                                                            label: `${text('globalLevel')}: ${levelOptions.find(option => option.value === level)?.label ?? level}`
                                                        },
                                                        ...levelOptions
                                                    ]}
                                                    onChange={value => {
                                                        const { level: _removed, ...rest } = policy;
                                                        setPlugin(name, value === 'inherit' ? rest : { ...rest, level: value });
                                                    }}
                                                />
                                            </div>
                                            <div className={styles.field}>
                                                <label htmlFor={limitId}>{text('pluginFileMiB')}</label>
                                                <TextField
                                                    className={styles.input}
                                                    type="number"
                                                    id={limitId}
                                                    error={state.invalidLimit(policy.maxFileBytes) ? text('limitError') : undefined}
                                                    value={pluginLimit}
                                                    placeholder={limit}
                                                    onChange={value => {
                                                        const { maxFileBytes: _removed, ...rest } = policy;
                                                        setPlugin(
                                                            name,
                                                            value === '' ? rest : { ...rest, maxFileBytes: state.editLimit(limitId, value) }
                                                        );
                                                    }}
                                                />
                                                <small>
                                                    {text('emptyInherits')} {limit} {text('mib')}
                                                </small>
                                            </div>
                                        </div>
                                        <LoggerSanitizerRules
                                            scope={limitId}
                                            validate={state.validateRules}
                                            rules={policy.sanitizer}
                                            text={text}
                                            onChange={sanitizer => {
                                                const { sanitizer: _removed, ...rest } = policy;
                                                setPlugin(name, sanitizer ? { ...rest, sanitizer } : rest);
                                            }}
                                        />
                                        <div className={styles.actions}>
                                            <Button onClick={() => setPlugin(name, { enabled: policy.enabled })}>
                                                {text('resetOverrides')}
                                            </Button>
                                        </div>
                                    </div>
                                ) : null}
                            </article>
                        );
                    })}
                    {!visible.length ? <p className={styles.muted}>{text('noPlugins')}</p> : null}
                </section>
            </div>
            <footer ref={state.footerRef} className={styles.footer}>
                {props.busy || props.loading || state.dirty ? (
                    <small>
                        {text(props.busy ? 'saving' : props.loading ? 'loading' : state.checkingPath ? 'previewLoading' : 'dirty')}
                    </small>
                ) : null}
                <div className={styles.actions}>
                    {props.onReload ? (
                        <IconButton
                            variant="neutral"
                            tooltip={text('reload')}
                            disabled={props.busy === true || props.loading === true}
                            onClick={state.reload}>
                            <RefreshIcon />
                        </IconButton>
                    ) : null}
                    <Button disabled={!state.dirty || props.busy === true || props.loading === true} onClick={state.cancel}>
                        {text('cancelChanges')}
                    </Button>
                    <Button type="submit" variant="primary" disabled={!state.dirty || props.busy === true || props.loading === true}>
                        {text('save')}
                    </Button>
                </div>
            </footer>
            <Modal
                open={state.reloadConfirming}
                initialFocus="dialog"
                onClose={state.cancelReload}
                title={<h2>{text('reloadTitle')}</h2>}
                closeLabel={text('close')}
                cardClassName={styles.reloadDialog}
                headerClassName={styles.dialogEdge}
                footerClassName={styles.dialogEdge}
                bodyClassName={styles.dialogBody}
                footer={
                    <div className={styles.actions}>
                        <Button onClick={state.cancelReload}>{text('cancel')}</Button>
                        <Button variant="danger" onClick={state.confirmReload}>
                            {text('confirmReload')}
                        </Button>
                    </div>
                }>
                <p>{text('reloadWarning')}</p>
            </Modal>
            <Modal
                open={state.confirming}
                initialFocus="dialog"
                onClose={state.cancelPath}
                title={<h2>{text('pathTitle')}</h2>}
                closeLabel={text('close')}
                cardClassName={styles.pathDialog}
                headerClassName={styles.dialogEdge}
                footerClassName={styles.dialogEdge}
                bodyClassName={styles.dialogBody}
                footer={
                    <div className={styles.actions}>
                        <Button onClick={state.cancelPath}>{text('cancel')}</Button>
                        <Button variant="danger" disabled={!state.previewReady} onClick={state.confirmPath}>
                            {text('confirmPath')}
                        </Button>
                    </div>
                }>
                <p>{text('pathWarning')}</p>
                <p>
                    {text('currentPath')}:{' '}
                    <code>{props.resolvedPath ?? props.savedConfig?.path ?? props.config.path ?? text('defaultPath')}</code>
                </p>
                <p>
                    {text('newPath')}: <code>{props.pathPreview?.path ?? state.pathDraft}</code>
                </p>
                {state.previewReady ? (
                    <>
                        <p>
                            {text('controlled')}: {props.pathPreview?.controlled}; {text('unknown')}: {props.pathPreview?.unknown}
                        </p>
                        <h3>{text('willDelete')}</h3>
                        <ul>
                            {props.pathPreview?.deleted.map(path => (
                                <li key={path}>
                                    <code>{path}</code>
                                </li>
                            ))}
                        </ul>
                        {!props.pathPreview?.deleted.length ? <p>{text('none')}</p> : null}
                        <h3>{text('willKeep')}</h3>
                        <ul>
                            {props.pathPreview?.preserved.map(path => (
                                <li key={path}>
                                    <code>{path}</code>
                                </li>
                            ))}
                        </ul>
                        {!props.pathPreview?.preserved.length ? <p>{text('none')}</p> : null}
                    </>
                ) : null}
            </Modal>
        </form>
    );
}
