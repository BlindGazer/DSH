import { cx, type DshActiveLocale, type DshTranslate, Tooltip } from '@kalex/dsh-core';
import type React from 'react';
import { useState } from 'react';
import type { DiscoveredRuleWithState } from '../../../shared/models/RouterModels.ts';
import styles from '../../app/routerStyles.module.scss';

export interface RuleRowProps {
    rule: DiscoveredRuleWithState;
    sessionId: string;
    openFile: (filePath: string) => Promise<void>;
    t?: DshTranslate;
    locale?: DshActiveLocale;
}

export function RuleRow({ rule, sessionId, openFile, t, locale = 'en' }: RuleRowProps): React.JSX.Element {
    const [showAllConditions, setShowAllConditions] = useState(false);
    const sourceName = rule.sourcePath.split(/[\\/]/).at(-1) ?? rule.sourcePath;
    const sourceDirectory = rule.sourcePath.slice(0, -sourceName.length);
    const fileUrl = `dsh-resource://file/session/${encodeURIComponent(sessionId)}/${rule.sourcePath
        .split(/[\\/]/)
        .map(encodeURIComponent)
        .join('/')}`;
    const description = rule.description ?? '';
    const hasDescription = description.trim().length > 0;
    const conditions = [...new Set(rule.appliesTo.length ? rule.appliesTo : [rule.reason])];
    const visibleConditions = showAllConditions ? conditions : conditions.slice(0, 1);

    return (
        <article className={styles.rule}>
            <details className={styles.ruleDetails}>
                <summary className={styles.ruleHeader}>
                    <svg className={styles.ruleChevron} focusable="false" viewBox="0 0 24 24" fill="none">
                        <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span className={styles.ruleHeading}>
                        <Tooltip className={cx(styles.rulePathTitle)} content={rule.sourcePath} triggerElement="span">
                            <span className={styles.ruleDirectory}>{sourceDirectory}</span>
                            <strong className={styles.ruleTitle}>{sourceName}</strong>
                        </Tooltip>
                        {hasDescription ? (
                            <Tooltip className={cx(styles.ruleDescriptionPreview)} content={description} triggerElement="span">
                                | {description}
                            </Tooltip>
                        ) : null}
                    </span>
                    <span className={styles.ruleBadges}>
                        <span className={styles.ruleScope}>{rule.area}</span>
                        <span className={cx(styles.pill, styles.ruleCharacters, rule.selected && styles.good)}>
                            {(rule.characters ?? description.length).toLocaleString(locale)} {t?.('chars') ?? 'chars'}
                        </span>
                    </span>
                </summary>
                <div className={styles.ruleContent}>
                    <div className={styles.rulePath}>
                        <span className={styles.rulePathLabel}>{t?.('path') ?? 'Path'}:</span>
                        <Tooltip className={cx(styles.rulePathLink)} content={rule.filePath} triggerElement="span">
                            <a
                                href={fileUrl}
                                onClick={event => {
                                    event.preventDefault();
                                    void openFile(rule.filePath);
                                }}>
                                {rule.sourcePath}
                            </a>
                        </Tooltip>
                        <Tooltip content={t?.('copyPath') ?? 'Copy path'} triggerElement="span">
                            <button
                                className={styles.ruleCopy}
                                type="button"
                                onClick={() => void navigator.clipboard?.writeText(rule.filePath).catch(() => undefined)}>
                                {t?.('copyPath') ?? 'Copy path'}
                            </button>
                        </Tooltip>
                    </div>
                    {hasDescription ? <pre>{description}</pre> : null}
                </div>
            </details>
            <footer className={styles.ruleFooter}>
                <span className={styles.ruleFooterLabel}>{t?.('appliesTo') ?? 'Applies to'}:</span>
                <div className={styles.ruleConditions}>
                    {visibleConditions.map(condition => (
                        <code key={condition}>{condition}</code>
                    ))}
                    {conditions.length > 1 ? (
                        <button className={styles.ruleMore} type="button" onClick={() => setShowAllConditions(!showAllConditions)}>
                            {showAllConditions
                                ? (t?.('less') ?? 'Less')
                                : (t?.('morePaths', { count: (conditions.length - 1).toLocaleString(locale) }) ??
                                  `+${conditions.length - 1} more`)}
                        </button>
                    ) : null}
                </div>
            </footer>
        </article>
    );
}
