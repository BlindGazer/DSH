import { IconButton, RefreshIcon, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import type { LoggerText } from '../shared/constants/localizations/logger.ts';
import type { LoggerSettingsRemote } from '../shared/remote.ts';
import styles from './LoggerManagementPanel.module.scss';
import { LoggerManagementPanel } from './LoggerManagementPanel.tsx';
import { useLoggerManagement } from './useLoggerManagement.ts';

export interface LoggerSettingsSectionProps {
    readonly remote: LoggerSettingsRemote;
    readonly text: LoggerText;
}
export function LoggerSettingsSection({ remote, text }: LoggerSettingsSectionProps): React.JSX.Element {
    const state = useLoggerManagement(remote);
    const theme = useEffectiveTheme();
    return (
        <section ref={state.sectionRef} className={`dsh-core-root ${styles.section}`} data-theme={theme}>
            {state.status === 'loading' && !state.config ? (
                <div role="status" tabIndex={-1}>
                    <Spinner />
                    <p>{text('loading')}</p>
                </div>
            ) : null}
            {!state.config ? (
                <IconButton variant="neutral" tooltip={text('reload')} disabled={state.status === 'loading'} onClick={state.reload}>
                    <RefreshIcon />
                </IconButton>
            ) : null}
            {state.config ? (
                <fieldset disabled={state.busy || state.status === 'loading'} className={styles.fieldset}>
                    <LoggerManagementPanel
                        key={`${state.snapshot?.config.path ?? ''}:${state.reloadVersion}`}
                        text={text}
                        config={state.config}
                        limits={state.limits}
                        {...(state.snapshot ? { savedConfig: state.snapshot.config, resolvedPath: state.snapshot.resolvedPath } : {})}
                        packageNames={state.snapshot?.packageNames ?? []}
                        onChange={state.setConfig}
                        onReload={state.reload}
                        busy={state.busy}
                        loading={state.status === 'loading'}
                        result={state.status === 'saved' || state.status === 'reloaded' ? state.status : undefined}
                        {...(state.preview ? { pathPreview: state.preview } : {})}
                        previewDraft={state.previewDraft}
                        pathPreviewStatus={state.previewStatus}
                        pathError={text('previewError')}
                        onInvalidatePreview={state.invalidatePreview}
                        onPreviewPath={path => {
                            void state.previewPath(path);
                        }}
                        onSave={config => {
                            void state.save(config);
                        }}
                    />
                </fieldset>
            ) : null}
        </section>
    );
}
