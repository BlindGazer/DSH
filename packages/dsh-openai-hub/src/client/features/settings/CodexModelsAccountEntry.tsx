import {
    Button,
    CircularProgress,
    type DshActiveLocale,
    type DshTranslate,
    IconButton,
    Modal,
    SettingsIcon,
    SwitchControl,
    Tooltip
} from '@kalex/dsh-core';
import { accountName } from '../../../shared/accountIdentity.ts';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../../../shared/constants/testId.ts';
import type { AccountSnapshot } from '../../../shared/remote.ts';
import { CodexAccountCard } from './CodexAccountCard.tsx';
import styles from './codexFooterStyles.module.scss';
import { useQuotaToggle } from './hooks/useCodexAccountPolling.ts';
import type { OpenAICodexController } from './openAICodexRuntime.ts';
export interface CodexModelsAccountEntryProps {
    readonly account: AccountSnapshot;
    readonly accounts: readonly AccountSnapshot[];
    readonly controller: OpenAICodexController;
    readonly locale: DshActiveLocale;
    readonly text: DshTranslate<OpenAICodexText>;
    readonly open: boolean;
    readonly accountActionPending: boolean;
    readonly deleteConfirmOpen: boolean;
    readonly reauthenticationPending: boolean;
    readonly onSignIn: () => void;
    readonly onDelete: () => void;
    readonly onCancelDelete: () => void;
    readonly onConfirmDelete: () => void;
    readonly onRenamed: (previousLabel: string, newLabel: string) => void;
    readonly onOpen: () => void;
    readonly onClose: () => void;
}
export function CodexModelsAccountEntry({
    account,
    accounts,
    controller,
    locale,
    text,
    open,
    accountActionPending,
    deleteConfirmOpen,
    reauthenticationPending,
    onSignIn,
    onDelete,
    onCancelDelete,
    onConfirmDelete,
    onRenamed,
    onOpen,
    onClose
}: CodexModelsAccountEntryProps) {
    const quota = useQuotaToggle(account, controller);
    const name = accountName(account);
    const settings = `${text('settingsAction')}: ${name}`;
    const enabled = account.models.filter(model => model.enabled).length;
    const number = new Intl.NumberFormat(locale);
    const percent = new Intl.NumberFormat(locale, { style: 'percent' });
    const summary = text('modelsEnabledSummary', { enabled: number.format(enabled), total: number.format(account.models.length) });
    const needsAttention = !account.loggedIn;
    const fiveHour = account.usageLimits.find(limit => limit.windowSeconds === 18_000);
    const weekly = account.usageLimits.find(limit => limit.windowSeconds === 604_800);
    const chartLimits = [
        ...(fiveHour ? [{ id: 'five-hour', name: text('fiveHourLimit'), usedPercent: fiveHour.usedPercent }] : []),
        { id: 'weekly', name: text('weeklyLimit'), usedPercent: weekly?.usedPercent }
    ];
    return (
        <>
            <section
                className={styles.container}
                data-account={account.accountLabel}
                data-testid={`${TestId.OpenAIHub.ModelsFooter}-${account.accountLabel}`}>
                <div className={styles.row}>
                    <div className={styles.accountName}>
                        <strong>{name}</strong>
                        {name !== account.accountLabel ? <small>{account.accountLabel}</small> : null}
                    </div>
                    <div className={styles.quotaCharts}>
                        <div className={styles.modelsUsageGroup}>
                            <span className={styles.modelsUsageSummary}>{summary}</span>
                            <span className={styles.modelsEnabledSegments}>
                                {account.models.map(model => (
                                    <span key={model.id} className={styles.modelsEnabledSegment} data-enabled={model.enabled} />
                                ))}
                            </span>
                        </div>
                        <div className={styles.modelsUsageIndicators}>
                            {chartLimits.map(limit => {
                                const remainingPercent =
                                    limit.usedPercent === undefined
                                        ? undefined
                                        : Math.max(0, Math.min(100, Math.round(100 - limit.usedPercent)));
                                const value = remainingPercent === undefined ? text('quotaNoData') : percent.format(remainingPercent / 100);
                                const label = `${limit.name}: ${value}`;
                                return (
                                    <Tooltip key={limit.id} content={label} side="top">
                                        <span className={styles.quotaIndicator}>
                                            {remainingPercent !== undefined && (
                                                <CircularProgress value={remainingPercent} size="standard" color="var(--dsh-ui-info)" />
                                            )}
                                            <span>{value}</span>
                                        </span>
                                    </Tooltip>
                                );
                            })}
                        </div>
                    </div>
                    <span className={styles.modelsUsageActions}>
                        {!needsAttention ? (
                            <Tooltip content={text('autoRefreshTooltip')} triggerElement="span" side="top">
                                <SwitchControl
                                    aria-label={`${text('autoRefreshLimits')}: ${name}`}
                                    checked={account.autoRefreshLimits}
                                    disabled={quota.busy}
                                    onChange={checked => void quota.change(checked)}
                                />
                            </Tooltip>
                        ) : undefined}
                        <span data-settings>
                            <Button className={styles.settings ?? ''} tooltip={settings} disabled={quota.busy} onClick={onOpen}>
                                <span className={styles.icon} role="img" aria-label={settings}>
                                    <SettingsIcon />
                                </span>
                            </Button>
                        </span>
                    </span>
                    {needsAttention ? (
                        <div className={styles.accountError}>
                            <p>{text('signInRequired')}</p>
                            <div className={styles.accountErrorActions} data-row-sign-in>
                                <Button variant="primary" disabled={accountActionPending || reauthenticationPending} onClick={onSignIn}>
                                    {text('signIn')}
                                </Button>
                                <IconButton
                                    tooltip={text('deleteAccount')}
                                    disabled={accountActionPending}
                                    className={styles.deletePendingAccountButton ?? ''}
                                    onClick={onDelete}>
                                    <svg viewBox="0 0 24 24" fill="none">
                                        <path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 14h11l1-14M9 7V4h6v3" />
                                    </svg>
                                </IconButton>
                            </div>
                        </div>
                    ) : undefined}
                </div>
                {account.catalogStatus === 'fallback' ? <span>{text('catalogLoading')}</span> : undefined}
            </section>
            <Modal
                open={deleteConfirmOpen}
                aria-label={text('deleteAccount')}
                initialFocus="dialog"
                closeDisabled={accountActionPending}
                onClose={onCancelDelete}
                title={text('deleteAccount')}
                closeLabel={text('close')}
                {...(styles.modalCard ? { cardClassName: styles.modalCard } : {})}>
                <div className={styles.confirmationBody}>
                    <p>{text('confirmAccount', { name, id: account.accountLabel })}</p>
                    <p>{text('deleteAccountConfirm')}</p>
                </div>
                <div className={styles.confirmationActions}>
                    <Button disabled={accountActionPending} onClick={onCancelDelete}>
                        {text('cancel')}
                    </Button>
                    <Button variant="danger" disabled={accountActionPending} onClick={onConfirmDelete}>
                        {accountActionPending ? text('working') : text('deleteAccount')}
                    </Button>
                </div>
            </Modal>
            {open ? (
                <CodexAccountCard
                    account={account}
                    accounts={accounts}
                    controller={controller}
                    locale={locale}
                    text={text}
                    title={`${text('title')}: ${name}`}
                    onSignIn={onSignIn}
                    onClose={onClose}
                    onRenamed={onRenamed}
                />
            ) : null}
        </>
    );
}
