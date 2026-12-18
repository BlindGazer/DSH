import { cx, type DshActiveLocale, Tooltip } from '@kalex/dsh-core';
import type React from 'react';
import { useState } from 'react';
import type { DiscoveredRuleWithState, RouterStateResponse } from '../../../shared/models/RouterModels.ts';
import styles from '../../app/routerStyles.module.scss';
import { RuleRow } from '../../components/common/RuleRow.tsx';

export interface CatalogTabProps {
    data: RouterStateResponse;
    t: (key: string) => string;
    locale?: DshActiveLocale;
    filter: 'all' | 'active' | 'skipped';
    setFilter: (filter: 'all' | 'active' | 'skipped') => void;
    openFile: (filePath: string) => Promise<void>;
}

export function CatalogTab({ data, t, locale = 'en', filter, setFilter, openFile }: CatalogTabProps): React.JSX.Element {
    const [search, setSearch] = useState('');
    const counts = {
        all: data.rules.length,
        active: data.rules.filter(rule => rule.selected).length,
        skipped: data.rules.filter(rule => !rule.selected).length
    };
    const query = search.trim().toLowerCase();
    const filteredRules = data.rules.filter(rule => {
        const matchesStatus = filter === 'all' || (filter === 'active' ? rule.selected : !rule.selected);
        if (!matchesStatus || !query) return matchesStatus;
        const fileName = rule.sourcePath.split(/[\\/]/).at(-1) ?? rule.sourcePath;
        return fileName.toLowerCase().includes(query) || (rule.description?.toLowerCase().includes(query) ?? false);
    });

    return (
        <section className={styles.panel}>
            <article className={styles.card}>
                <div className={cx(styles.cardHeading, styles.catalogHeading)}>
                    <h2>
                        {t('allRules')} <span className={styles.rulesTotal}>{data.rules.length.toLocaleString(locale)}</span>
                    </h2>
                    <div className={styles.catalogControls}>
                        <div className={styles.ruleSearch}>
                            <svg viewBox="0 0 24 24" fill="none">
                                <path
                                    d="M21 21l-4.35-4.35M16.65 10.85a5.8 5.8 0 11-11.6 0 5.8 5.8 0 0111.6 0z"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            </svg>
                            <input
                                className={styles.ruleFilter}
                                type="text"
                                placeholder={t('filterRules')}
                                value={search}
                                onChange={event => setSearch(event.currentTarget.value)}
                            />
                            {search ? (
                                <Tooltip className={cx(styles.ruleSearchTip)} content={t('clearFilter')} triggerElement="span">
                                    <button className={styles.ruleSearchClear} type="button" onClick={() => setSearch('')}>
                                        <svg viewBox="0 0 24 24" fill="none">
                                            <path d="M6 18L18 6M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                        </svg>
                                    </button>
                                </Tooltip>
                            ) : null}
                        </div>
                        <fieldset className={styles.segments}>
                            {(['all', 'active', 'skipped'] as const).map(value => (
                                <button
                                    key={value}
                                    type="button"
                                    className={cx(styles.segmentButton, filter === value && styles.selected)}
                                    onClick={() => setFilter(value)}>
                                    {t(value)} ({counts[value]})
                                </button>
                            ))}
                        </fieldset>
                    </div>
                </div>
                {filteredRules.length ? (
                    <div className={styles.list}>
                        {filteredRules.map((rule: DiscoveredRuleWithState) => (
                            <RuleRow key={rule.source} rule={rule} sessionId={data.sessionId} openFile={openFile} t={t} locale={locale} />
                        ))}
                    </div>
                ) : (
                    <p className={styles.muted}>{data.rules.length ? t('noMatchingRules') : t('noRules')}</p>
                )}
            </article>
            <div className={styles.grid}>
                <article className={styles.card}>
                    <details>
                        <summary>
                            {t('areas')} ({data.areas.length})
                        </summary>
                        <ul className={styles.list}>
                            {data.areas.map((area: { name: string; path: readonly string[]; reason: string }) => (
                                <li key={area.name}>
                                    <code>{area.name}</code>
                                    <span>
                                        {Array.from(area.path).join(' OR ')}; {area.reason}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </details>
                </article>
                <article className={styles.card}>
                    <details>
                        <summary>
                            {t('registeredSkills')} ({data.skills.length})
                        </summary>
                        <ul className={styles.list}>
                            {data.skills.map(skill => (
                                <li key={skill.name}>
                                    <code>{skill.invocation?.userInvocable ? `/${skill.name}` : skill.name}</code>
                                    <span>
                                        {skill.description}
                                        <small>{skill.sourcePath}</small>
                                    </span>
                                </li>
                            ))}
                        </ul>
                        {!data.skills.length ? <p className={styles.muted}>{t('noSkills')}</p> : null}
                    </details>
                </article>
            </div>
        </section>
    );
}
