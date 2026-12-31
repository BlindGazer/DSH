import { z } from 'zod';

interface AccountIdentity {
    accountLabel: string;
    displayName?: string | undefined;
}

export const AccountErrorsSchema = z
    .object({
        displayName: z.literal('duplicateName').optional(),
        accountLabel: z.enum(['requiredLabel', 'longLabel', 'labelStart', 'labelCharacters', 'duplicateLabel']).optional()
    })
    .strict();
export type AccountErrors = z.infer<typeof AccountErrorsSchema>;

export function accountName(account: AccountIdentity): string {
    return account.displayName?.trim() || account.accountLabel;
}

export function distinctAccountId(account: AccountIdentity): string {
    return accountName(account).toLowerCase() === account.accountLabel.toLowerCase() ? '' : account.accountLabel;
}

export function accountCaption(account: AccountIdentity): string {
    const id = distinctAccountId(account);
    return id ? `${accountName(account)} (${id})` : accountName(account);
}

export function accountErrors(
    candidate: AccountIdentity,
    accounts: readonly AccountIdentity[],
    originalLabel?: string
): AccountErrors | undefined {
    const others = accounts.filter(account => account.accountLabel !== originalLabel);
    const label = candidate.accountLabel;
    const errors: AccountErrors = {};
    if (!label) errors.accountLabel = 'requiredLabel';
    else if (label.length > 32) errors.accountLabel = 'longLabel';
    else if (!/^[a-z]/.test(label)) errors.accountLabel = 'labelStart';
    else if (/[^a-z0-9-]/.test(label)) errors.accountLabel = 'labelCharacters';
    else if (others.some(account => account.accountLabel === label)) errors.accountLabel = 'duplicateLabel';
    const name = accountName(candidate);
    if (name && others.some(account => accountName(account) === name)) errors.displayName = 'duplicateName';
    return errors.displayName || errors.accountLabel ? errors : undefined;
}
