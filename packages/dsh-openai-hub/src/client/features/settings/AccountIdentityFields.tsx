import { type DshTranslate, TextField } from '@kalex/dsh-core';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import styles from './codexStyles.module.scss';
import type { useAccountIdentity } from './hooks/useAccountIdentity.ts';

interface AccountIdentityFieldsProps {
    readonly identity: ReturnType<typeof useAccountIdentity>;
    readonly text: DshTranslate<OpenAICodexText>;
    readonly disabled?: boolean;
}

export function AccountIdentityFields({ identity, text, disabled = false }: AccountIdentityFieldsProps) {
    return (
        <div className={styles.identityFields}>
            <div>
                <label htmlFor={identity.nameId}>{text('accountName')}</label>
                <TextField
                    id={identity.nameId}
                    value={identity.displayName}
                    onChange={identity.changeName}
                    disabled={disabled}
                    placeholder={identity.label}
                    error={identity.nameError ? text(identity.nameError) : undefined}
                />
                {identity.nameError ? null : <small>{text('accountNameHint')}</small>}
            </div>
            <div>
                <label htmlFor={identity.labelId}>{text('accountLabel')}</label>
                <TextField
                    id={identity.labelId}
                    value={identity.label}
                    onChange={identity.changeLabel}
                    disabled={disabled}
                    spellCheck={false}
                    error={identity.labelError ? text(identity.labelError) : undefined}
                />
                {identity.labelError ? null : <small>{text('accountLabelHint')}</small>}
                {identity.labelChanged ? <small className={styles.labelWarning}>{text('labelWarning')}</small> : null}
            </div>
        </div>
    );
}
