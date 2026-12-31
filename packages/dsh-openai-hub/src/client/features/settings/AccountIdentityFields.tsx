import { type DshTranslate, InfoIcon, TextField, Tooltip } from '@kalex/dsh-core';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import styles from './codexStyles.module.scss';
import type { useAccountIdentity } from './hooks/useAccountIdentity.ts';

interface AccountIdentityFieldsProps {
    readonly identity: ReturnType<typeof useAccountIdentity>;
    readonly text: DshTranslate<OpenAICodexText>;
    readonly disabled?: boolean;
    readonly requireProviderId?: boolean;
}

export function AccountIdentityFields({ identity, text, disabled = false, requireProviderId = false }: AccountIdentityFieldsProps) {
    return (
        <div className={styles.identityFields}>
            <div>
                <div className={styles.fieldCaption}>
                    <label htmlFor={identity.nameId}>{text('accountName')}</label>
                    <Tooltip content={text('accountNameHint')} side="top" triggerClassName={styles.fieldHelp ?? ''}>
                        <span role="img" aria-label={text('accountNameHint')}>
                            <InfoIcon />
                        </span>
                    </Tooltip>
                </div>
                <TextField
                    id={identity.nameId}
                    value={identity.displayName}
                    onChange={identity.changeName}
                    disabled={disabled}
                    placeholder={identity.label}
                    error={identity.nameError ? text(identity.nameError) : undefined}
                />
            </div>
            <div>
                <div className={styles.fieldCaption}>
                    <label htmlFor={identity.labelId}>{text('accountLabel')}</label>
                    {requireProviderId ? <span className={styles.requiredMark}>*</span> : null}
                    <Tooltip content={text('accountLabelHint')} side="top" triggerClassName={styles.fieldHelp ?? ''}>
                        <span role="img" aria-label={text('accountLabelHint')}>
                            <InfoIcon />
                        </span>
                    </Tooltip>
                </div>
                <TextField
                    id={identity.labelId}
                    required={requireProviderId}
                    value={identity.label}
                    onChange={identity.changeLabel}
                    disabled={disabled}
                    spellCheck={false}
                    error={identity.labelError ? text(identity.labelError) : undefined}
                />
                {identity.labelChanged ? <small className={styles.labelWarning}>{text('labelWarning')}</small> : null}
            </div>
        </div>
    );
}
