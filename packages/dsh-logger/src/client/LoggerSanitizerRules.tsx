import { CollectionAddButton, IconButton, TextField, TrashIcon } from '@kalex/dsh-core';
import type { LoggerText } from '../shared/constants/localizations/logger.ts';
import type { SanitizerRules } from '../shared/index.ts';
import { BASE_KEYS } from '../shared/redaction.ts';
import { isValidSanitizerRule, MAX_SANITIZER_RULES } from '../shared/sanitizerRules.ts';
import styles from './LoggerManagementPanel.module.scss';
import { ruleFieldId } from './ruleFields.ts';
import { useLoggerSanitizerRules } from './useLoggerSanitizerRules.ts';

export interface LoggerSanitizerRulesProps {
    readonly scope: string;
    readonly validate: boolean;
    readonly rules: SanitizerRules | undefined;
    readonly onChange: (rules: SanitizerRules | undefined) => void;
    readonly text: LoggerText;
    readonly isGlobal?: boolean;
}

export function LoggerSanitizerRules(props: LoggerSanitizerRulesProps): React.JSX.Element {
    const { rules, text, isGlobal } = props;
    const { rowIds, update, add, remove } = useLoggerSanitizerRules(props);
    return (
        <div className={styles.rules}>
            {isGlobal ? (
                <div className={styles.field}>
                    <h3>{text('sanitizerRequired')}</h3>
                    <code>{BASE_KEYS.join(', ')}</code>
                    <small>{text('sanitizerRequiredHelp')}</small>
                </div>
            ) : null}
            <h3>{text(isGlobal ? 'sanitizer' : 'pluginRules')}</h3>
            <p className={styles.muted}>{text(isGlobal ? 'sanitizerGlobal' : 'sanitizerInherited')}</p>
            <div className={styles.grid}>
                {(['keys', 'paths'] as const).map(kind => (
                    <section className={styles.collection} key={kind}>
                        <details open>
                            <summary>
                                <h3>{text(kind === 'keys' ? 'sanitizerKeys' : 'sanitizerPaths')}</h3>
                            </summary>
                            <small>{text(kind === 'keys' ? 'keysHelp' : 'pathsHelp')}</small>
                            {rowIds[kind].map((rowId, index) => {
                                const id = ruleFieldId(props.scope, kind, index);
                                const value = rules?.[kind]?.[index] ?? '';
                                const label = `${text(kind === 'keys' ? 'sanitizerKey' : 'sanitizerPath')} ${index + 1}`;
                                return (
                                    <div className={styles.rule} key={rowId}>
                                        <label htmlFor={id}>{label}</label>
                                        <TextField
                                            className={`${styles.input} ${styles.machineValue}`}
                                            spellCheck={false}
                                            autoComplete="off"
                                            id={id}
                                            value={value}
                                            error={
                                                props.validate && !isValidSanitizerRule(kind, value)
                                                    ? text(kind === 'keys' ? 'sanitizerKeyError' : 'sanitizerPathError')
                                                    : undefined
                                            }
                                            onChange={next =>
                                                update(
                                                    kind,
                                                    (rules?.[kind] ?? []).map((item, position) => (position === index ? next : item))
                                                )
                                            }
                                        />
                                        <IconButton
                                            variant="danger"
                                            tooltip={`${text('remove')}: ${label}`}
                                            onClick={() => remove(kind, index)}>
                                            <TrashIcon />
                                        </IconButton>
                                    </div>
                                );
                            })}
                            {!rules?.[kind]?.length ? <small>{text('noRules')}</small> : null}
                            {rowIds[kind].length >= MAX_SANITIZER_RULES ? <small>{text('ruleLimit')}</small> : null}
                            <CollectionAddButton disabled={rowIds[kind].length >= MAX_SANITIZER_RULES} onClick={() => add(kind)}>
                                {text(kind === 'keys' ? 'addKey' : 'addPath')}
                            </CollectionAddButton>
                        </details>
                    </section>
                ))}
            </div>
        </div>
    );
}
