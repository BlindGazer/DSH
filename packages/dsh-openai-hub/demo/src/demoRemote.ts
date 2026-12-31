import { accountErrors } from '../../src/shared/accountIdentity.ts';
import { duplicateModelIds, modelName } from '../../src/shared/accounts.ts';
import { catalogFallbackError, catalogStorageError } from '../../src/shared/constants/catalog-errors.ts';
import { DuplicateAccountLoginError } from '../../src/shared/constants/oauth-errors.ts';
import type { AccountSnapshot, LoginRequest, OpenAICodexSnapshot, OpenAIHubRemote, ResetRequest } from '../../src/shared/remote.ts';
import { demoReplies } from './demoReplies.ts';

export const scenes = [
    'accounts',
    'periods',
    'expired',
    'retry',
    'loading',
    'catalog',
    'usage',
    'uncertain',
    'conflict',
    'writeFailure',
    'duplicate',
    'firstRead',
    'empty'
] as const;
export const extraScenes = [
    'reference',
    'loginCatalog',
    'storage',
    'fallback',
    'delayed',
    'delayedFailure',
    'unavailable',
    'already_redeemed',
    'no_credit',
    'nothing_to_reset',
    'account_changed',
    'resetSignIn'
] as const;
export type DemoScene = (typeof scenes)[number] | (typeof extraScenes)[number];
export const callback = 'https://example.invalid/callback';
const deviceUri = 'https://example.invalid/device';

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
    const weekly = { name: 'Codex', windowSeconds: 604800, usedPercent, resetAt: now + 78 * 3600000 };
    const hours = { name: 'Codex', windowSeconds: 18000, usedPercent: 18, resetAt: now + 135 * 60000 };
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
        usageCredits: '24',
        usageCreditsUnlimited: false,
        usageResetCredits: weeklyOnly ? 0 : 2,
        resetScope: crypto.randomUUID(),
        resetCards: weeklyOnly
            ? []
            : [
                  { id: 'demo-reset', expiresAt: now + 86400000 },
                  { id: 'demo-next', expiresAt: now + 864000000 }
              ],
        resetCardsStatus: 'ready',
        usageUpdatedAt: now,
        usageError: ''
    };
}

function sampleAccounts(twoLimits: boolean, scene: DemoScene): AccountSnapshot[] {
    if (scene === 'empty') return [];
    const home = account('openai-home', 'Home', !twoLimits && scene !== 'periods');
    const work = account('openai-work', 'Work', true, scene === 'usage' ? 100 : 0);
    if (scene === 'reference') {
        const year = new Date().getFullYear();
        const resetCards = [
            { id: 'demo-reset', expiresAt: new Date(year, 11, 31, 23, 59, 59).getTime() },
            { id: 'demo-next', expiresAt: new Date(year + 1, 0, 15, 23, 59, 59).getTime() }
        ];
        const catalog = [
            'gpt-5.6-luna',
            'gpt-5.6-sol',
            'gpt-5.6-terra',
            'gpt-6-astra',
            'gpt-6-luna',
            'gpt-6-sol',
            'gpt-6.1-sol',
            'gpt-6.2-astra',
            'gpt-reserve',
            'codex-auto-review',
            'gpt-6.1-terra',
            'gpt-6.2-sol',
            'gpt-6.3-astra'
        ];
        const models = catalog.map((id, index) => ({ id, name: ['Terra', 'Sol', 'Astra'][index - 10] ?? id, enabled: index >= 10 }));
        const sample = { models, resetCards, usageResetCredits: resetCards.length };
        return [
            { ...home, ...sample, accountLabel: 'home' },
            { ...work, ...sample, accountLabel: 'work' }
        ];
    }
    if (scene === 'loginCatalog') return [{ ...home, loggedIn: false }, work];
    if (scene === 'loading') return [{ ...home, catalogStatus: 'fallback' }, work];
    if (scene === 'usage') {
        return [
            {
                ...home,
                autoRefreshLimits: false,
                usageStatus: 'error',
                usageLimits: [],
                usageCredits: '',
                usageResetCredits: 2,
                resetCards: [],
                resetCardsStatus: 'error'
            },
            { ...work, usageLimited: true }
        ];
    }
    if (scene !== 'periods') return [home, { ...work, loggedIn: scene !== 'expired' }];
    const hourly = { name: 'Codex', windowSeconds: 3600, usedPercent: 90, resetAt: Date.now() + 30 * 60000 };
    const daily = { name: 'Codex', windowSeconds: 86400, usedPercent: 32, resetAt: Date.now() + 12 * 3600000 };
    const hours = home.usageLimits.slice(0, 1);
    return [
        { ...home, usageLimits: twoLimits ? [...hours, daily] : hours },
        { ...work, usageLimits: [hourly] }
    ];
}

// Вместо сетевой границы используем состояние одной страницы. Контроллер и формы остаются настоящими.
export function demoRemote(twoLimits: boolean, scene: DemoScene, count: (operation: 'catalog' | 'snapshots' | 'writes' | 'quota') => void) {
    let accounts = sampleAccounts(twoLimits, scene);
    let pending: LoginRequest | undefined;
    let retry = false;
    let rejected = false;
    let duplicate = false;
    let catalogFailed = scene === 'catalog' || scene === 'loginCatalog';
    const replies = demoReplies();
    if (scene === 'firstRead') replies.arm('check');
    if (scene === 'delayed' || scene === 'delayedFailure') replies.arm('catalog');
    const checkWrite = () => {
        count('writes');
        if (scene !== 'writeFailure' || rejected) return;
        rejected = true;
        throw new Error('Synthetic write failure');
    };
    let uncertain: ResetRequest | undefined;
    const snapshot = async (): Promise<OpenAICodexSnapshot> => {
        const browser = pending?.authMethod === 'browser-oauth';
        return {
            accounts,
            status: retry || duplicate ? 'error' : pending ? 'waiting' : 'done',
            deviceCode: pending && !browser ? 'DEMO-0000' : '',
            verificationUri: pending ? (browser ? callback : deviceUri) : '',
            error: duplicate ? DuplicateAccountLoginError : '',
            retryAvailable: retry,
            callbackUrlRequested: browser && !retry
        };
    };
    const finishLogin = () => {
        if (!pending) return snapshot();
        const { accountLabel, displayName, authMethod, reauthenticate } = pending;
        if (scene === 'duplicate' && !reauthenticate) {
            pending = undefined;
            duplicate = true;
            return snapshot();
        }
        const connected = accounts.find(item => item.accountLabel === accountLabel);
        const result: AccountSnapshot = {
            ...(reauthenticate && connected ? connected : account(accountLabel, displayName)),
            authMethod,
            loggedIn: true,
            catalogStatus: catalogFailed ? 'error' : 'ready'
        };
        if (scene === 'resetSignIn' && reauthenticate && uncertain?.accountLabel === accountLabel) {
            // Другая учётная запись с теми же меткой и идентификаторами карт.
            result.resetScope = crypto.randomUUID();
            delete result.resetResult;
            uncertain = undefined;
        }
        count('writes');
        accounts = connected ? accounts.map(item => (item === connected ? result : item)) : [...accounts, result];
        pending = undefined;
        retry = false;
        return snapshot();
    };
    const update = (label: string, patch: Partial<AccountSnapshot>) => {
        accounts = accounts.map(item => (item.accountLabel === label ? { ...item, ...patch } : item));
        return snapshot();
    };
    let holdRecheck = false;
    const holdRefresh = async () => {
        const held = replies.wait('change');
        if (!held) return;
        await held;
        // Если снимок уже запрошен, даём отдельно вернуть и результат повторной сверки.
        holdRecheck = replies.getSnapshot().check === 'waiting';
    };
    const remote: OpenAIHubRemote = {
        snapshot() {
            count('snapshots');
            if (holdRecheck) {
                holdRecheck = false;
                replies.arm('check');
            }
            if (pending?.accountLabel === 'openai-work' && scene === 'expired') {
                const held = replies.wait('login');
                if (held) {
                    // Вход уже подтверждён в браузере, но старый клиент ещё не получил результат опроса.
                    return finishLogin().then(async result => {
                        await held;
                        return {
                            ...result,
                            accounts: result.accounts.map(item =>
                                item.accountLabel === 'openai-work' ? { ...item, catalogStatus: 'fallback' as const } : item
                            )
                        };
                    });
                }
            }
            return replies.wait('check')?.then(snapshot) ?? snapshot();
        },
        async startLogin(input) {
            duplicate = false;
            const errors = !input.reauthenticate && accountErrors(input, accounts);
            if (errors) return { ...(await snapshot()), loginErrors: errors, status: 'error' };
            if (scene === 'conflict' && !input.reauthenticate && !rejected) {
                rejected = true;
                return { ...(await snapshot()), loginErrors: { accountLabel: 'duplicateLabel' }, status: 'error' };
            }
            pending = input;
            return snapshot();
        },
        cancelLogin() {
            retry = false;
            pending = undefined;
            return snapshot();
        },
        retryLogin: () => (retry ? finishLogin() : snapshot()),
        async submitCallbackUrl({ url }) {
            if (url !== callback || pending?.authMethod !== 'browser-oauth') throw new Error('Expected the example URL');
            retry = scene === 'retry';
            return retry ? snapshot() : finishLogin();
        },
        async updateAccount({ accountLabel, newLabel, autoRefreshLimits, displayName }) {
            checkWrite();
            if (scene === 'conflict' && displayName !== undefined && !rejected) {
                rejected = true;
                return { ...(await snapshot()), accountErrors: { displayName: 'duplicateName' } };
            }
            if (uncertain?.accountLabel === accountLabel) uncertain = { ...uncertain, accountLabel: newLabel };
            // Снимок Work должен отражать состояние до переименования, даже если ответ придёт последним.
            const result = update(accountLabel, {
                accountLabel: newLabel,
                autoRefreshLimits,
                ...(displayName === undefined ? {} : { displayName: displayName || undefined })
            });
            if (accountLabel === 'openai-work' && displayName === undefined) await replies.wait('work');
            if (accountLabel === 'openai-home' && newLabel !== accountLabel) await replies.wait('rename');
            if (displayName !== undefined) await replies.wait('change');
            return result;
        },
        async deleteAccount({ accountLabel }) {
            checkWrite();
            const held = replies.wait('change');
            if (held) {
                await held;
                if (accounts.some(item => item.accountLabel === accountLabel && item.catalogStatus === 'fallback'))
                    await update(accountLabel, { catalogStatus: 'error', catalogError: catalogFallbackError });
                throw new Error('Synthetic delete failure');
            }
            if (uncertain?.accountLabel === accountLabel) uncertain = undefined;
            accounts = accounts.filter(item => item.accountLabel !== accountLabel);
            return snapshot();
        },
        async refreshCatalog({ accountLabel, afterLogin }) {
            count('catalog');
            const scope = accounts.find(item => item.accountLabel === accountLabel)?.resetScope;
            if (!afterLogin) await holdRefresh();
            const held = replies.wait('catalog');
            if (held) {
                await held;
                if (scene === 'delayedFailure') throw new Error('Synthetic catalog failure');
            }
            if (!accounts.some(item => item.accountLabel === accountLabel && item.resetScope === scope)) return snapshot();
            if (!rejected && (scene === 'fallback' || scene === 'storage')) {
                rejected = true;
                return update(accountLabel, {
                    catalogStatus: 'error',
                    catalogError: scene === 'fallback' ? catalogFallbackError : catalogStorageError
                });
            }
            const models = accounts.find(item => item.accountLabel === accountLabel)?.models ?? [];
            if (catalogFailed) return update(accountLabel, { catalogStatus: 'error' });
            if (models.some(model => model.id === 'gpt-reserve')) return update(accountLabel, { catalogStatus: 'ready', catalogError: '' });
            return update(accountLabel, {
                catalogStatus: 'ready',
                catalogError: '',
                models: [...models, { id: 'gpt-reserve', name: 'gpt-reserve', enabled: true }]
            });
        },
        async refreshUsage({ accountLabel, automatic }) {
            count('quota');
            if (!automatic) await holdRefresh();
            const current = accounts.find(item => item.accountLabel === accountLabel);
            if (scene === 'usage' && current?.usageStatus === 'error') {
                if (!automatic && !rejected) {
                    rejected = true;
                    throw new Error('Synthetic quota failure');
                }
                const fresh = account(accountLabel, current.displayName);
                return update(accountLabel, {
                    usageStatus: 'ready',
                    usageUpdatedAt: fresh.usageUpdatedAt,
                    usageLimits: twoLimits ? fresh.usageLimits : fresh.usageLimits.slice(-1),
                    usageCredits: fresh.usageCredits,
                    resetCards: fresh.resetCards,
                    resetCardsStatus: 'ready'
                });
            }
            return update(accountLabel, {
                usageUpdatedAt: Date.now(),
                usageLimits: current?.usageLimits.map(limit => ({ ...limit, usedPercent: Math.min(100, limit.usedPercent + 1) })) ?? []
            });
        },
        async saveModels({ accountLabel, models }) {
            const held = replies.wait('models');
            if (held) {
                count('writes');
                rejected = true;
                await held;
                throw new Error('Synthetic write failure');
            }
            checkWrite();
            const duplicates = duplicateModelIds(models);
            if (scene === 'conflict' && !rejected && models[0]) {
                rejected = true;
                duplicates.add(models[0].id);
            }
            if (duplicates.size) return { ...(await snapshot()), duplicateModelIds: [...duplicates] };
            if (!models.some(model => model.enabled)) throw new Error('Expected an enabled model');
            const result = update(accountLabel, { models: models.map(model => ({ ...model, name: modelName(model) })) });
            await replies.wait('change');
            return result;
        },
        async consumeReset(request) {
            checkWrite();
            const { accountLabel, creditId, idempotencyKey } = request;
            const current = accounts.find(item => item.accountLabel === accountLabel);
            if (current && current.resetScope !== request.resetScope) return { ...(await snapshot()), resetOutcome: 'account_changed' };
            if (!current?.resetCards.some(card => card.id === creditId) || !request.confirmed) throw new Error('Unknown card');
            if (scene === 'account_changed') {
                const changed = await update(accountLabel, { resetCards: [], usageResetCredits: undefined });
                return { ...changed, resetOutcome: 'account_changed' };
            }
            if (scene === 'unavailable' || scene === 'already_redeemed' || scene === 'no_credit' || scene === 'nothing_to_reset') {
                const remaining =
                    scene === 'no_credit' ? [] : current.resetCards.filter(card => scene !== 'already_redeemed' || card.id !== creditId);
                return update(accountLabel, { resetResult: scene, resetCards: remaining, usageResetCredits: remaining.length });
            }
            if ((scene === 'uncertain' || (scene === 'resetSignIn' && !rejected)) && !uncertain) {
                rejected = true;
                uncertain = request;
                return update(accountLabel, { resetResult: 'unknown', loggedIn: scene !== 'resetSignIn' });
            }
            if (
                uncertain &&
                (uncertain.idempotencyKey !== idempotencyKey || uncertain.creditId !== creditId || uncertain.accountLabel !== accountLabel)
            )
                throw new Error('Expected the same request');
            uncertain = undefined;
            const resetCards = current.resetCards.filter(card => card.id !== creditId);
            return update(accountLabel, {
                resetCards,
                usageResetCredits: resetCards.length,
                resetResult: 'reset',
                usageLimits: current.usageLimits.map(limit => ({ ...limit, usedPercent: 0 }))
            });
        },
        reportUiError: async () => true as const,
        reportUiReady: async () => true as const
    };
    return {
        scene,
        twoLimits,
        remote,
        replies,
        replace(label: string) {
            accounts = accounts.map(item =>
                item.accountLabel === label
                    ? { ...account(label, 'Replacement', item.usageLimits.length === 1), loggedIn: item.loggedIn }
                    : item
            );
            if (pending?.accountLabel === label) pending = undefined;
            if (uncertain?.accountLabel === label) uncertain = undefined;
        },
        approveDevice: () => (pending?.authMethod === 'device-code' ? finishLogin() : snapshot()),
        recover: () => {
            catalogFailed = false;
        },
        finish: () => replies.finish('catalog')
    };
}
