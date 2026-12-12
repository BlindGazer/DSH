import { useId, useState } from 'react';
import { AccountLabelSchema } from '../../../../shared/accounts.ts';
import type { AccountSnapshot } from '../../../../shared/remote.ts';

function suggestedLabel(name: string): string {
    const label = name.trim().toLowerCase().replace(/\s+/g, '-');
    return AccountLabelSchema.safeParse(label).success ? label : '';
}

export function useAccountIdentity(account?: AccountSnapshot) {
    const nameId = useId();
    const labelId = useId();
    const initial = { displayName: account?.displayName ?? '', label: account?.accountLabel ?? '' };
    const [{ displayName, label }, setDraft] = useState(initial);
    return {
        nameId,
        labelId,
        displayName,
        label,
        labelChanged: account !== undefined && account.accountLabel !== label,
        reset: () => setDraft(initial),
        changeName: (name: string) =>
            setDraft({
                displayName: name,
                label: !label || label === suggestedLabel(displayName) ? suggestedLabel(name) : label
            }),
        changeLabel: (value: string) => setDraft({ displayName, label: value || suggestedLabel(displayName) })
    };
}
