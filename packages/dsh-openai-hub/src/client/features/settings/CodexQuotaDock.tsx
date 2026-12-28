import { CircularProgress, type DshActiveLocale, LinearProgress, Popover, Tooltip, useEffectiveTheme } from '@kalex/dsh-core';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../../../shared/constants/testId.ts';
import styles from './codexFooterStyles.module.scss';
import { formatQuotaReset } from './formatQuotaReset.ts';
import { useCodexQuotaDock } from './hooks/useCodexQuotaDock.ts';
import type { ModelDirectories } from './modelSelectionSource.ts';
import type { OpenAICodexController } from './openAICodexRuntime.ts';
import { quotaWindows } from './quotaWindows.ts';

export interface CodexQuotaDockProps {
    readonly controller: OpenAICodexController;
    readonly directories: ModelDirectories;
    readonly sessionId?: string;
    readonly locale: DshActiveLocale;
    readonly text: (key: OpenAICodexText) => string;
}
export function CodexQuotaDock({ controller, directories, sessionId, locale, text }: CodexQuotaDockProps) {
    const theme = useEffectiveTheme();
    const { account, visible } = useCodexQuotaDock(controller, directories, sessionId);
    if (!visible || !account) return undefined;
    const limits = quotaWindows(account.usageLimits, locale, text);
    const primaryLimit = limits.find(limit => limit.windowSeconds === 18_000) ?? limits[0];
    if (!primaryLimit) return undefined;
    const primaryLabel = `${primaryLimit.label}: ${primaryLimit.value}`;
    return (
        <span className={`dsh-core-root ${styles.modelsUsageIndicators}`} data-theme={theme} data-testid={TestId.OpenAIHub.QuotaDock}>
            {/* В закреплённой панели ввода DSH ограничивает позиционирование fixed-элементов. */}
            <Tooltip triggerElement="span" side="top" portal="body" content={primaryLabel}>
                <Popover
                    {...(styles.quotaDockTrigger ? { triggerClassName: styles.quotaDockTrigger } : {})}
                    content={
                        <div className={styles.quotaTooltip}>
                            {limits.map(limit => (
                                <div key={limit.key} className={styles.quotaTooltipItem}>
                                    <div className={styles.quotaTooltipLabel}>
                                        <span>{limit.label}</span>
                                        <span>{limit.value}</span>
                                    </div>
                                    {limit.resetAt > 0 ? (
                                        <div className={styles.quotaTooltipReset}>{formatQuotaReset(limit.resetAt, text, locale)}</div>
                                    ) : undefined}
                                    <LinearProgress value={limit.remaining} size="small" color="accent" />
                                </div>
                            ))}
                        </div>
                    }>
                    <CircularProgress value={primaryLimit.remaining} size="small" />
                    <span>{primaryLimit.value}</span>
                </Popover>
            </Tooltip>
        </span>
    );
}
