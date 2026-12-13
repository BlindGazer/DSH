import { modelName } from '../../src/shared/accounts.ts';
import type { AccountSnapshot, OpenAICodexSnapshot, OpenAIHubRemote } from '../../src/shared/remote.ts';

const ids = [
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.1-terra',
    'gpt-6-luna',
    'gpt-6.2-astra',
    'gpt-6.1-sol',
    'gpt-5.6-luna',
    'gpt-5.6-sol',
    'gpt-5.6-terra',
    'gpt-6-astra',
    'gpt-5.5-astra',
    'gpt-5.5-terra',
    'codex-auto-review'
];

function account(accountLabel: string, displayName?: string, weeklyOnly = false, usedPercent = 32): AccountSnapshot {
    const now = Date.now();
    const weekly = { name: 'weekly', windowSeconds: 604800, usedPercent, resetAt: now + 78 * 3600000 };
    const hours = { name: '5h', windowSeconds: 18000, usedPercent: 77, resetAt: now + 138 * 60000 };
    return {
        accountLabel,
        displayName,
        authMethod: weeklyOnly ? 'browser-oauth' : 'device-code',
        autoRefreshLimits: true,
        models: ids.map((id, index) => ({
            id,
            name: ['Astra', 'Sol', 'Terra', 'Luna'][index] ?? id,
            enabled: [0, 2, 3, 4].includes(index)
        })),
        catalogStatus: 'ready',
        catalogError: '',
        loggedIn: true,
        expiresAt: 0,
        usageStatus: 'ready',
        usageLimited: false,
        usageLimits: weeklyOnly ? [weekly] : [hours, weekly],
        usageCredits: '',
        usageCreditsUnlimited: false,
        usageResetCredits: weeklyOnly ? 0 : 1,
        resetCards: weeklyOnly ? [] : [{ id: 'demo-reset' }],
        resetCardsStatus: 'ready',
        usageUpdatedAt: now,
        usageError: ''
    };
}

// Вместо сетевой границы используем состояние одной страницы. Контроллер и формы остаются настоящими.
export function demoRemote(twoLimits = false): OpenAIHubRemote {
    let accounts = [account('openai-work', 'Work', true, 39), account('openai-home', 'Home', !twoLimits)];
    const snapshot = async (): Promise<OpenAICodexSnapshot> => ({
        accounts,
        status: 'done',
        deviceCode: '',
        verificationUri: '',
        error: ''
    });
    const update = (label: string, patch: Partial<AccountSnapshot>) => {
        accounts = accounts.map(item => (item.accountLabel === label ? { ...item, ...patch } : item));
        return snapshot();
    };
    return {
        snapshot,
        startLogin({ accountLabel, displayName, authMethod, reauthenticate }) {
            if (!reauthenticate) accounts = [...accounts, { ...account(accountLabel, displayName), authMethod }];
            return snapshot();
        },
        cancelLogin: snapshot,
        retryLogin: snapshot,
        submitCallbackUrl: snapshot,
        updateAccount({ accountLabel, newLabel, autoRefreshLimits, displayName }) {
            return update(accountLabel, {
                accountLabel: newLabel,
                autoRefreshLimits,
                ...(displayName === undefined ? {} : { displayName: displayName || undefined })
            });
        },
        deleteAccount({ accountLabel }) {
            accounts = accounts.filter(item => item.accountLabel !== accountLabel);
            return snapshot();
        },
        refreshCatalog: snapshot,
        refreshUsage: snapshot,
        saveModels: ({ accountLabel, models }) =>
            update(accountLabel, { models: models.map(model => ({ ...model, name: modelName(model) })) }),
        consumeReset: ({ accountLabel }) => update(accountLabel, { resetCards: [], usageResetCredits: 0, resetResult: 'reset' }),
        reportUiError: async () => true as const,
        reportUiReady: async () => true as const
    };
}
