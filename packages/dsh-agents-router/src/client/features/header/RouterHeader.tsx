import { cx, IconButton, OutlineSettingsIcon, Tooltip } from '@kalex/dsh-core';
import type React from 'react';
import type { RouterPostBody, RouterStateResponse } from '../../../shared/models/RouterModels.ts';
import styles from '../../app/routerStyles.module.scss';
import settings from '../global-settings/settingsStyles.module.scss';

export interface RouterHeaderProps {
    data: RouterStateResponse;
    t: (key: string) => string;
    pollActive: boolean;
    slowPoll: boolean;
    pollInterval: number;
    busy: boolean;
    run: (action: () => Promise<void>) => Promise<void>;
    post: <T = void>(route: string, body?: RouterPostBody) => Promise<T>;
    onSettings: () => void;
}

export function RouterHeader({
    data,
    t,
    pollActive,
    slowPoll,
    pollInterval,
    busy,
    run,
    post,
    onSettings
}: RouterHeaderProps): React.JSX.Element {
    return (
        <header className={styles.header}>
            <div className={styles.headerTitle}>
                <Tooltip className={cx(styles.muted, styles.headerProject)} content={data.projectRoot} triggerElement="span">
                    {data.projectRoot}
                </Tooltip>
                <h1>
                    {t('router')} <span className={styles.muted}>{data.sessionId}</span>
                </h1>
                <span className={styles.muted}>{data.status === 'idle' ? t('idle') : t('running')}</span>
            </div>
            <div className={styles.actions}>
                <span className={cx(styles.pill, styles.syncBadge, pollActive && styles.live)}>
                    {pollActive
                        ? `${t('autoSync')}: ${slowPoll ? '10' : pollInterval / 1000} ${t('seconds')}`
                        : `${t('autoSync')}: ${t('paused')}`}
                </span>
                <button
                    className={cx(styles.button, styles.buttonHeader)}
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => post('refresh'))}>
                    {t('refresh')}
                </button>
                <button
                    className={cx(styles.button, styles.buttonHeader)}
                    type="button"
                    disabled={busy || !data.canReset}
                    onClick={() => void run(() => post('reset'))}>
                    {t('reset')}
                </button>
                <IconButton className={cx(settings.gear, settings.navigationGear)} tooltip={t('pluginSettings')} onClick={onSettings}>
                    <OutlineSettingsIcon />
                </IconButton>
            </div>
        </header>
    );
}
