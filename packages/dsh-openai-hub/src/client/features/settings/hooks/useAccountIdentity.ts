import { useId, useState } from 'react';
import { type AccountErrors, accountErrors, accountName } from '../../../../shared/accountIdentity.ts';
import { AccountLabelSchema } from '../../../../shared/accounts.ts';
import type { AccountSnapshot } from '../../../../shared/remote.ts';

function suggestedLabel(name: string): string {
    const label = name.trim().toLowerCase().replace(/\s+/g, '-');
    return AccountLabelSchema.safeParse(label).success ? label : '';
}

interface RejectedIdentity {
    name: string;
    label: string;
    errors: AccountErrors;
}

export function useAccountIdentity(accounts: readonly AccountSnapshot[], account?: AccountSnapshot) {
    const nameId = useId();
    const labelId = useId();
    const initial = {
        displayName: account?.displayName ?? '',
        label: account?.accountLabel ?? '',
        checkName: account !== undefined,
        checkLabel: account !== undefined
    };
    const [draft, setDraft] = useState(initial);
    const { displayName, label, checkName, checkLabel } = draft;
    const [rejected, setRejected] = useState<RejectedIdentity>();
    const candidate = { displayName, accountLabel: label };
    const name = accountName(candidate);
    const errors = accountErrors(candidate, accounts, account?.accountLabel);
    // Отказ сервера относится к конкретному значению, даже если список аккаунтов еще не обновился.
    const nameError = errors?.displayName ?? (rejected?.name === name ? rejected.errors.displayName : undefined);
    const labelError = errors?.accountLabel ?? (rejected?.label === label ? rejected.errors.accountLabel : undefined);
    return {
        nameId,
        labelId,
        displayName,
        label,
        nameError: checkName ? nameError : undefined,
        labelError: checkLabel ? labelError : undefined,
        invalid: Boolean((checkName && nameError) || (checkLabel && labelError)),
        validate: () => {
            setDraft({ ...draft, checkName: true, checkLabel: true });
            if (nameError || labelError) document.getElementById(nameError ? nameId : labelId)?.focus();
            return !nameError && !labelError;
        },
        labelChanged: account !== undefined && account.accountLabel !== label,
        reject: (issues: AccountErrors) => setRejected({ name, label, errors: issues }),
        reset: () => {
            setRejected(undefined);
            setDraft(initial);
        },
        changeName: (value: string) => {
            const nextLabel = !label || label === suggestedLabel(displayName) ? suggestedLabel(value) : label;
            setDraft({ displayName: value, label: nextLabel, checkName: true, checkLabel: checkLabel || nextLabel !== label });
        },
        changeLabel: (value: string) => setDraft({ ...draft, label: value || suggestedLabel(displayName), checkLabel: true })
    };
}
