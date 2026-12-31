// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildCoreThemeStyles, getDshTheme, NotificationHost } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { CodexModelsFooterEntry } from '../src/client/features/settings/CodexModelsFooterEntry.tsx';
import { type CodexSettingsPanelProps, CodexSettingsPanel as LoginForm } from '../src/client/features/settings/CodexSettingsPanel.tsx';
import footerStyles from '../src/client/features/settings/codexFooterStyles.module.scss';
import styles from '../src/client/features/settings/codexStyles.module.scss';
import { useCodexModelsFooterEntry } from '../src/client/features/settings/hooks/useCodexModelsFooterEntry.ts';
import type { OpenAICodexRemote } from '../src/client/features/settings/openAICodexRuntime.ts';
import { OpenAICodexController } from '../src/client/features/settings/openAICodexRuntime.ts';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import type { AccountSnapshot, OpenAICodexSnapshot } from '../src/shared/remote.ts';
import { isolateHubDocument } from './isolateHubDocument.ts';

beforeEach(isolateHubDocument);

function CodexSettingsPanel(props: Omit<CodexSettingsPanelProps, 'state'>) {
    const { state } = useCodexModelsFooterEntry(props.controller);
    return <LoginForm {...props} state={state} />;
}

const account = (accountLabel: string): AccountSnapshot => ({
    accountLabel,
    authMethod: 'device-code',
    autoRefreshLimits: false,
    models: [{ id: `${accountLabel}/model`, name: 'Model', enabled: true }],
    catalogStatus: 'ready',
    catalogError: '',
    loggedIn: true,
    expiresAt: 0,
    usageStatus: 'ready',
    usageLimited: false,
    usageLimits: [],
    usageCredits: '',
    usageCreditsUnlimited: false,
    resetCards: [],
    resetCardsStatus: 'idle',
    usageUpdatedAt: 0,
    usageError: ''
});
const snapshot: OpenAICodexSnapshot = {
    accounts: [account('alpha'), account('beta')],
    status: 'done',
    deviceCode: '',
    verificationUri: '',
    error: ''
};
function makeRemote(value: OpenAICodexSnapshot): OpenAICodexRemote {
    return {
        snapshot: vi.fn(async () => value),
        startLogin: vi.fn(async () => value),
        cancelLogin: vi.fn(async () => value),
        retryLogin: vi.fn(async () => value),
        submitCallbackUrl: vi.fn(async () => value),
        updateAccount: vi.fn(async () => value),
        deleteAccount: vi.fn(async () => value),
        refreshCatalog: vi.fn(async () => value),
        refreshUsage: vi.fn(async () => value),
        saveModels: vi.fn(async () => value),
        consumeReset: vi.fn(async () => value),
        reportUiError: vi.fn(async () => true as const),
        reportUiReady: vi.fn(async () => true as const)
    };
}
const text = translateOpenAICodex.bind(undefined, 'en');
function settingsButton(container: HTMLElement): HTMLButtonElement {
    const button = [...container.querySelectorAll('button')].find(item => !item.hasAttribute('data-checked') && !item.textContent?.trim());
    if (!button) throw new Error('Account settings button missing');
    return button;
}
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
afterEach(() => {
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
    cleanup();
    sessionStorage.clear();
    document.documentElement.removeAttribute('data-theme');
});
describe('OpenAI Hub account settings', () => {
    it('shares one subscription across the named account controls, login and model editor', async () => {
        const api = makeRemote(snapshot);
        const controller = new OpenAICodexController(api);
        const subscribe = vi.spyOn(controller, 'subscribe');
        onTestFinished(() => {
            subscribe.mockRestore();
        });
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const gear = await screen.findByRole('button', { name: 'OpenAI Hub settings: beta' });
        expect(screen.getByRole('switch', { name: 'Automatically refresh usage limits: beta', checked: false })).toBeTruthy();
        fireEvent.click(gear);
        const dialog = screen.getByRole('dialog', { name: 'OpenAI Hub: beta' });
        const refresh = within(dialog).getByRole('button', { name: 'Refresh models' });
        act(() => refresh.focus());
        await act(async () => {
            fireEvent.click(refresh);
        });
        expect(document.activeElement).toBe(refresh);
        fireEvent.click(within(dialog).getByText('Edit models'));
        expect(screen.getByRole('dialog', { name: 'Available models - beta' })).toBeTruthy();
        fireEvent.keyDown(document, { key: 'Escape' });
        fireEvent.keyDown(document, { key: 'Escape' });
        fireEvent.click(screen.getByText('Add account (2)'));
        expect(screen.getByRole('dialog', { name: 'Add account' })).toBeTruthy();
        expect(subscribe).toHaveBeenCalledOnce();
        expect(api.snapshot).toHaveBeenCalledOnce();
    });

    it('retains usage diagnostics without showing a notification during polling or when opening settings later', async () => {
        const reason = 'Usage response has missing or incomplete credit data';
        const work = { ...account('work'), autoRefreshLimits: true, usageCredits: '12.50' };
        const api = makeRemote({ ...snapshot, accounts: [work] });
        vi.mocked(api.refreshUsage).mockResolvedValue({ ...snapshot, accounts: [{ ...work, usageStatus: 'error', usageError: reason }] });
        const controller = new OpenAICodexController(api);
        render(<NotificationHost locale="en" />);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const button = settingsButton(await screen.findByTestId('openai-hub-models-footer-work'));
        vi.useFakeTimers();
        try {
            fireEvent.click(button);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(300_000);
            });
            expect(controller.getSnapshot().snapshot?.accounts[0]?.usageError).toBe(reason);
            expect(api.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
            expect(document.querySelector('aside')).toBeNull();
            fireEvent.keyDown(screen.getByTestId('dsh-modal-card'), { key: 'Escape' });
            fireEvent.click(button);
            expect(document.querySelector('aside')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
    it.each([
        ['en', 'light'],
        ['en', 'dark'],
        ['ru', 'light'],
        ['ru', 'dark']
    ] as const)('shows localized authorization cards in %s with the %s theme', async (locale, theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        const t = translateOpenAICodex.bind(undefined, locale);
        const controller = new OpenAICodexController(makeRemote(snapshot));
        render(<CodexSettingsPanel controller={controller} text={t} />);
        fireEvent.click(await screen.findByRole('button', { name: t('addAccountWithCount', { count: 2 }) }));
        const group = screen.getByRole('group', { name: t('authMethod') });
        const device = within(group).getByDisplayValue<HTMLInputElement>('device-code');
        const browser = within(group).getByDisplayValue<HTMLInputElement>('browser-oauth');
        expect(device.checked).toBe(true);
        expect(browser.checked).toBe(false);
        expect(group.closest('[data-theme]')?.getAttribute('data-theme')).toBe(theme);
        expect(within(group).getByText(t('browserOAuthDescription'))).toBeTruthy();
        expect(screen.queryByRole('combobox', { name: t('authMethod') })).toBeNull();
        fireEvent.click(within(group).getByText(t('browserOAuthDescription')));
        expect(browser.checked).toBe(true);
        expect(device.checked).toBe(false);
    });
    it.each([
        ['en', 'light'],
        ['en', 'dark'],
        ['ru', 'light'],
        ['ru', 'dark']
    ] as const)('shows callback progress until completion in %s with the %s theme', async (locale, theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        const t = translateOpenAICodex.bind(undefined, locale);
        const empty: OpenAICodexSnapshot = { ...snapshot, accounts: [], status: 'idle' };
        const waiting: OpenAICodexSnapshot = {
            ...empty,
            status: 'waiting',
            callbackUrlRequested: true,
            verificationUri: 'https://auth.openai.com/oauth/authorize'
        };
        let current = empty;
        const api = makeRemote(empty);
        const pending = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.snapshot).mockImplementation(async () => current);
        vi.mocked(api.startLogin).mockImplementation(async () => {
            current = waiting;
            return current;
        });
        vi.mocked(api.submitCallbackUrl).mockReturnValueOnce(pending.promise);
        const controller = new OpenAICodexController(api);
        render(<CodexSettingsPanel controller={controller} text={t} />);
        fireEvent.click(await screen.findByRole('button', { name: t('addAccount') }));
        fireEvent.change(screen.getByLabelText(t('accountLabel')), { target: { value: 'work' } });
        fireEvent.click(screen.getByDisplayValue('browser-oauth'));
        fireEvent.click(screen.getByRole('button', { name: t('login') }));
        const input = await screen.findByLabelText(t('manualCallbackLabel'));
        fireEvent.change(input, { target: { value: 'http://localhost:1455/auth/callback?code=test-code&state=test-state' } });
        expect(api.submitCallbackUrl).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: t('submitCallback') }));
        const dialog = screen.getByTestId('dsh-modal-card');
        expect(await within(dialog).findByText(t('signingIn'))).toBeTruthy();
        expect(within(dialog).getByText(t('signingInHint'))).toBeTruthy();
        expect(within(dialog).queryByText(t('waiting'))).toBeNull();
        expect(within(dialog).queryByRole('link')).toBeNull();
        expect(within(dialog).queryByLabelText(t('manualCallbackLabel'))).toBeNull();
        expect(within(dialog).queryByRole('button', { name: t('submitCallback') })).toBeNull();
        expect(within(dialog).getByRole('button', { name: t('cancel') })).toBeTruthy();
        current = { ...empty, status: 'starting', callbackUrlRequested: false };
        await act(async () => pending.resolve(current));
        expect(within(dialog).getByText(t('signingIn'))).toBeTruthy();
        current = { ...empty, status: 'done', accounts: [account('work')] };
        await act(async () => {
            await controller.load(true);
        });
        await waitFor(() => expect(screen.queryByTestId('dsh-modal-card')).toBeNull(), { timeout: 2500 });
    });

    it('offers a manual retry after token-exchange timeout without asking for the callback again', async () => {
        const timedOut: OpenAICodexSnapshot = {
            ...snapshot,
            accounts: [],
            status: 'error',
            retryAvailable: true,
            error: 'Connection timed out.'
        };
        const api = makeRemote(timedOut);
        let current = timedOut;
        vi.mocked(api.snapshot).mockImplementation(async () => current);
        vi.mocked(api.retryLogin).mockImplementationOnce(async () => {
            current = { ...timedOut, status: 'starting', retryAvailable: false, error: '' };
            return current;
        });
        const controller = new OpenAICodexController(api);
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccount') }));
        const dialog = screen.getByTestId('dsh-modal-card');
        expect(within(dialog).getByText('Connection timed out.')).toBeTruthy();
        expect(within(dialog).getByRole('button', { name: text('retry') })).toBeTruthy();
        expect(within(dialog).queryByLabelText(text('manualCallbackLabel'))).toBeNull();
        fireEvent.click(within(dialog).getByRole('button', { name: text('retry') }));
        await waitFor(() => expect(api.retryLogin).toHaveBeenCalledOnce());
        expect(await within(dialog).findByText(text('signingIn'))).toBeTruthy();
        expect(api.submitCallbackUrl).not.toHaveBeenCalled();
    });

    it('blocks invalid callbacks but keeps a valid URL retryable after a transport failure', async () => {
        const waiting: OpenAICodexSnapshot = {
            ...snapshot,
            accounts: [],
            status: 'waiting',
            callbackUrlRequested: true,
            verificationUri: 'https://auth.openai.com/oauth/authorize'
        };
        const api = makeRemote(waiting);
        vi.mocked(api.submitCallbackUrl).mockRejectedValueOnce(new Error('Synthetic rejection'));
        const controller = new OpenAICodexController(api);
        render(<NotificationHost locale="en" />);
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccount') }));
        const callback = 'http://localhost:1455/auth/callback?code=test-code&state=test-state';
        const field = await screen.findByLabelText(text('manualCallbackLabel'));
        for (const [value, message] of [
            ['invalid', 'callbackFailed'],
            ['https://example.invalid/callback', 'callbackEndpoint'],
            ['localhost:1455/auth/callback?state=value', 'callbackMissingCode'],
            ['localhost:1455/auth/callback?code=value', 'callbackMissingState'],
            [`${callback}&code=two`, 'callbackDuplicateCode'],
            [`${callback}&state=two`, 'callbackDuplicateState']
        ] as const) {
            fireEvent.change(field, { target: { value } });
            expect(field).toHaveProperty('value', value);
            expect(screen.getByText(text(message))).toBeTruthy();
            const submit = screen.getByRole('button', { name: text('submitCallback') });
            expect(submit).toHaveProperty('disabled', true);
            fireEvent.click(submit);
        }
        expect(api.submitCallbackUrl).not.toHaveBeenCalled();
        expect(screen.queryByRole('complementary')).toBeNull();
        fireEvent.change(field, { target: { value: callback } });
        fireEvent.click(screen.getByRole('button', { name: text('submitCallback') }));
        const notice = await screen.findByRole('complementary');
        expect(notice.textContent).toContain(text('callbackRetry'));
        expect(notice.textContent).not.toMatch(/test-code|test-state|Synthetic rejection/);
        expect(screen.queryByText(text('signingIn'))).toBeNull();
        expect(screen.getByDisplayValue(callback)).toBeTruthy();
        expect(screen.getByRole('button', { name: text('submitCallback') }).hasAttribute('disabled')).toBe(false);
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: text('submitCallback') }));
        });
        expect(api.submitCallbackUrl).toHaveBeenCalledTimes(2);
        expect(api.submitCallbackUrl).toHaveBeenLastCalledWith({ url: callback });
    });

    it.each(['device-code', 'browser-oauth'] as const)('submits the selected %s authorization card', async authMethod => {
        const api = makeRemote({ ...snapshot, status: 'idle', accounts: [] });
        const pending = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.startLogin).mockReturnValueOnce(pending.promise);
        const controller = new OpenAICodexController(api);
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccount') }));
        fireEvent.change(screen.getByRole('textbox', { name: text('accountLabel') }), { target: { value: 'work' } });
        fireEvent.click(screen.getByDisplayValue(authMethod));
        fireEvent.click(screen.getByRole('button', { name: text('login') }));
        await waitFor(() => expect(api.startLogin).toHaveBeenCalledWith({ accountLabel: 'work', authMethod }));
        expect(screen.getByRole('group', { name: text('authMethod') }).hasAttribute('disabled')).toBe(true);
        await act(async () => pending.resolve({ ...snapshot, status: 'waiting', accounts: [] }));
    });
    it.each(['light', 'dark'] as const)('uses the Core collection add action in the %s theme', async theme => {
        document.documentElement.setAttribute('data-theme', theme);
        const controller = new OpenAICodexController(makeRemote(snapshot));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const button = await screen.findByRole('button', { name: 'Add account (2)' });
        expect(button.dataset.testid).toBe('dsh-button');
        expect(button.querySelector('svg[focusable="false"]')).toBeTruthy();
        expect(button.closest('.dsh-core-root')?.getAttribute('data-theme')).toBe(theme);
        fireEvent.click(button);
        expect(await screen.findByTestId('dsh-modal-card')).toBeTruthy();
    });
    it('does not show a catalog failure in the account information panel', async () => {
        const failedCatalog = { ...account('alpha'), catalogStatus: 'error' as const };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [failedCatalog] }));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);

        const panel = await screen.findByTestId('openai-hub-models-footer-alpha');

        expect(within(panel).queryByText('Catalog refresh failed; showing saved models.')).toBeNull();
        fireEvent.click(settingsButton(panel));
        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).queryByText('Catalog refresh failed; showing saved models.')).toBeNull();
    });
    it('copies the verification URL from beside the open-page link', async () => {
        const verificationUri = 'https://auth.openai.com/codex/device';
        const waiting = { ...snapshot, status: 'waiting' as const, deviceCode: 'ABCD-EFGH', verificationUri };
        const writeText = vi.fn(async (_value: string) => undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        const controller = new OpenAICodexController(makeRemote(waiting));
        render(<CodexSettingsPanel controller={controller} text={text} />);

        const copyButton = await screen.findByTestId('dsh-icon-button');
        expect(copyButton.hasAttribute('title')).toBe(false);
        fireEvent.pointerEnter(copyButton);
        expect(await screen.findByText('Copy verification link')).toBeTruthy();
        fireEvent.click(copyButton);

        await waitFor(() => expect(writeText).toHaveBeenCalledWith(verificationUri));
        expect(await screen.findByText('Verification link copied')).toBeTruthy();
        writeText.mockRejectedValueOnce(new Error('Clipboard access denied'));
        fireEvent.click(copyButton);
        expect(await screen.findByText('Could not copy verification link')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Add account (2)' }));
        const dialog = await screen.findByTestId('dsh-modal-card');
        fireEvent.click(within(dialog).getByTestId('dsh-icon-button'));
        await waitFor(() => expect(writeText).toHaveBeenCalledTimes(3));
        expect(within(dialog).getByText('Verification link copied')).toBeTruthy();
    });
    it('keeps the login form available after a failed request following an earlier success', async () => {
        const api = makeRemote(snapshot);
        vi.mocked(api.startLogin).mockRejectedValueOnce(new Error('network'));
        render(<NotificationHost locale="en" />);
        render(<CodexSettingsPanel controller={new OpenAICodexController(api)} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccountWithCount', { count: 2 }) }));
        const name = screen.getByLabelText(text('accountName'));
        fireEvent.change(name, { target: { value: 'Home' } });
        fireEvent.click(screen.getByRole('button', { name: text('login') }));
        expect(await screen.findByText(text('loginFailed'))).toBeTruthy();
        expect(screen.getByRole('complementary').textContent).toContain(text('loginRetry'));
        expect(screen.queryByText('network')).toBeNull();
        expect(screen.queryByText(text('connected'))).toBeNull();
        expect(screen.getByLabelText(text('accountName'))).toHaveProperty('value', 'Home');
        expect(screen.getByRole('button', { name: text('login') })).toHaveProperty('disabled', false);
    });
    it('keeps both quota switches locked independently until their own responses arrive', async () => {
        const api = makeRemote(snapshot);
        const first = Promise.withResolvers<OpenAICodexSnapshot>();
        const second = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.updateAccount).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        render(<NotificationHost locale="en" />);
        render(<CodexModelsFooterEntry controller={new OpenAICodexController(api)} locale="en" text={text} />);
        const alpha = await screen.findByRole('switch', { name: /alpha$/ });
        const beta = screen.getByRole('switch', { name: /beta$/ });
        fireEvent.click(alpha);
        fireEvent.click(beta);
        expect(alpha).toHaveProperty('disabled', true);
        expect(beta).toHaveProperty('disabled', true);
        expect(screen.getByRole('button', { name: 'OpenAI Hub settings: alpha' })).toHaveProperty('disabled', true);
        fireEvent.click(alpha);
        expect(api.updateAccount).toHaveBeenCalledTimes(2);
        await act(async () => second.reject(new Error('network')));
        expect(alpha).toHaveProperty('disabled', true);
        expect(beta).toHaveProperty('disabled', false);
        await act(async () => first.reject(new Error('network')));
        expect(alpha).toHaveProperty('disabled', false);
        const notice = screen.getByRole('complementary');
        expect(within(notice).getByRole('alert').textContent).toBe(text('autoRefreshFailed', { name: 'beta' }));
        expect(screen.getAllByText(text('autoRefreshFailed', { name: 'beta' }))).toHaveLength(1);
        fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss notification' }));
        expect(screen.getByRole('alert').textContent).toBe(text('autoRefreshFailed', { name: 'alpha' }));
    });
    it('loads the full model catalog after first authorization', async () => {
        const fallback = { ...snapshot, status: 'done' as const, accounts: [{ ...account('alpha'), catalogStatus: 'fallback' as const }] };
        const ready = { ...fallback, accounts: [{ ...account('alpha'), catalogStatus: 'ready' as const }] };
        const api = makeRemote(ready);
        vi.mocked(api.startLogin).mockResolvedValueOnce(fallback);
        vi.mocked(api.refreshCatalog).mockResolvedValueOnce(ready);
        const controller = new OpenAICodexController(api);

        const result = await controller.startLogin('alpha', 'device-code');

        expect(api.refreshCatalog).toHaveBeenCalledWith({ accountLabel: 'alpha', afterLogin: true });
        expect(result.accounts[0]?.catalogStatus).toBe('ready');
    });
    it('shows localized remaining percentages in the Core circular progress tooltips', async () => {
        const localized = {
            ...account('alpha'),
            usageLimits: [
                { name: 'Codex', usedPercent: 8, windowSeconds: 18_000, resetAt: 0 },
                { name: 'Codex', usedPercent: 7, windowSeconds: 604_800, resetAt: 0 }
            ]
        };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [localized] }));
        render(<CodexModelsFooterEntry controller={controller} locale="ru" text={translateOpenAICodex.bind(undefined, 'ru')} />);

        const footer = await screen.findByTestId('openai-hub-models-footer-alpha');
        const charts = [...footer.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)];

        expect(charts).toHaveLength(2);
        for (const [index, label] of ['Лимит на 5 часов: 92%', 'Недельный лимит: 93%'].entries()) {
            const chart = charts[index];
            if (!chart) throw new Error('Quota chart missing');
            expect(chart.matches('[title]')).toBe(false);
            expect(chart.querySelector('title')).toBeNull();
            fireEvent.pointerEnter(chart);
            expect(await screen.findByText(label)).toBeTruthy();
            fireEvent.pointerLeave(chart);
        }
    });
    it('hides the five-hour chart when only the weekly limit is available', async () => {
        const localized = {
            ...account('alpha'),
            usageLimits: [{ name: 'Codex', usedPercent: 7, windowSeconds: 604_800, resetAt: 0 }]
        };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [localized] }));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);

        const footer = await screen.findByTestId('openai-hub-models-footer-alpha');
        expect(footer.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(1);
        expect(within(footer).getByText('93%')).toBeTruthy();
    });
    it.each([true, false])('keeps the latest quota data when automatic refresh is toggled to %s', async enabled => {
        const current = {
            ...account('alpha'),
            autoRefreshLimits: !enabled,
            usageStatus: 'ready' as const,
            usageLimits: [{ name: 'Codex', usedPercent: 20, windowSeconds: 18000, resetAt: 1234 }],
            usageResetCredits: 2,
            usageUpdatedAt: 1234
        };
        const cleared = { ...account('alpha'), autoRefreshLimits: enabled };
        const api = makeRemote({ ...snapshot, accounts: [cleared] });
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [current] });
        const controller = new OpenAICodexController(api);
        await controller.load();

        const result = await controller.updateAccount('alpha', 'alpha', enabled);
        const updated = result.accounts.find(candidate => candidate.accountLabel === 'alpha');

        expect(updated?.autoRefreshLimits).toBe(enabled);
        expect(updated?.usageLimits).toEqual(current.usageLimits);
        expect(updated?.usageUpdatedAt).toBe(1234);
        expect(updated?.usageResetCredits).toBe(2);
    });
    it('does not overwrite a newer usage sample returned with the toggle response', async () => {
        const previous = { ...account('alpha'), usageUpdatedAt: 100, usageResetCredits: 2 };
        const current = { ...previous, autoRefreshLimits: true, usageUpdatedAt: 200, usageResetCredits: 1 };
        const api = makeRemote({ ...snapshot, accounts: [current] });
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [previous] });
        const controller = new OpenAICodexController(api);
        await controller.load();

        const updated = await controller.updateAccount('alpha', 'alpha', true);

        expect(updated.accounts[0]).toStrictEqual(current);
    });
    it('migrates a pending reset under the confirmed new label before rendering its renamed card', async () => {
        const prefix = '@kalex/dsh-openai-hub.pending-reset';
        const idempotencyKey = '00000000-0000-4000-8000-000000000001';
        sessionStorage.setItem(`${prefix}-credit:alpha`, 'credit-original');
        sessionStorage.setItem(`${prefix}-request:alpha`, idempotencyKey);
        sessionStorage.setItem(`${prefix}-credit:renamed`, 'stale-credit');
        const api = makeRemote({ ...snapshot, accounts: [account('alpha')] });
        vi.mocked(api.updateAccount).mockResolvedValueOnce({ ...snapshot, accounts: [account('renamed')] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        fireEvent.click(await screen.findByRole('button', { name: 'Rename' }));
        const footer = screen.getByTestId('openai-hub-modal-footer');
        expect(
            within(footer)
                .getAllByRole('button')
                .map(button => button.textContent)
        ).toEqual(['Cancel', 'Save']);
        const name = screen.getByLabelText('Display name');
        expect(name).toHaveProperty('value', '');
        fireEvent.change(name, { target: { value: 'Home Office' } });
        expect(screen.getByLabelText('Provider ID')).toHaveProperty('value', 'alpha');
        fireEvent.change(screen.getByRole('textbox', { name: 'Provider ID' }), { target: { value: 'renamed' } });
        expect(screen.getByText(text('labelWarning'))).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(await screen.findByTestId('openai-hub-models-footer-renamed')).toBeTruthy();
        expect(await screen.findByTestId('openai-hub-account-renamed')).toBeTruthy();
        expect(api.updateAccount).toHaveBeenCalledWith({
            accountLabel: 'alpha',
            newLabel: 'renamed',
            displayName: 'Home Office',
            autoRefreshLimits: false
        });
        expect(sessionStorage.getItem(`${prefix}-credit:alpha`)).toBeFalsy();
        expect(sessionStorage.getItem(`${prefix}-request:alpha`)).toBeFalsy();
        expect(sessionStorage.getItem(`${prefix}-credit:renamed`)).toBe('credit-original');
        expect(sessionStorage.getItem(`${prefix}-request:renamed`)).toBe(idempotencyKey);
        expect(api.consumeReset).not.toHaveBeenCalled();
    });
    it.each(['light', 'dark'])('inherits the footer theme and background token in %s mode', async theme => {
        document.documentElement.dataset.theme = theme;
        const controller = new OpenAICodexController(makeRemote(snapshot));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const alphaPanel = await screen.findByTestId('openai-hub-models-footer-alpha');
        fireEvent.click(settingsButton(alphaPanel));
        const card = await screen.findByTestId('openai-hub-account-alpha');
        fireEvent.click(within(card).getByRole('button', { name: 'Edit models' }));
        await screen.findByText('Available models - alpha');
        const dialog = screen.getByTestId('dsh-modal-card');
        expect(dialog.classList).toContain(styles.modalCard);
        expect(dialog?.closest('.dsh-core-root')?.getAttribute('data-theme')).toBe(theme);
        const css = readFileSync(resolve(import.meta.dirname, '../src/client/features/settings/codexStyles.module.scss'), 'utf8');
        expect(css).toMatch(/\.modalCard\s*\{[^}]*background:\s*var\(--dsh-ui-bg-modal\)/);
        expect(dialog?.closest('.dsh-core-root')).toBe(screen.getByTestId('openai-hub-models-footer'));
        expect(card.hasAttribute('data-theme')).toBe(false);
        expect(buildCoreThemeStyles()).toContain(`--dsh-ui-bg-modal:${getDshTheme(theme).tokens.bgModal}`);
    });
    it('returns focus to settings when successful reauthentication removes the sign-in button', async () => {
        const work = account('work');
        const api = makeRemote({ ...snapshot, accounts: [{ ...work, loggedIn: false }] });
        vi.mocked(api.startLogin).mockResolvedValueOnce({ ...snapshot, accounts: [work] });
        render(<CodexModelsFooterEntry controller={new OpenAICodexController(api)} locale="en" text={text} />);
        const row = await screen.findByTestId('openai-hub-models-footer-work');
        const signIn = within(row).getByRole('button', { name: 'Sign in' });
        act(() => signIn.focus());
        fireEvent.click(signIn);
        fireEvent.click(within(screen.getByTestId('dsh-modal-card')).getByRole('button', { name: 'Sign in' }));
        await waitFor(() => expect(screen.queryByTestId('dsh-modal-card')).toBeNull());
        expect(signIn.isConnected).toBe(false);
        expect(document.activeElement).toBe(settingsButton(row));
    });
    it('locks sign-in during account operations and restores focus to sign-in on cancel in settings', async () => {
        const expired = { ...snapshot, accounts: [{ ...account('work'), loggedIn: false }] };
        const api = makeRemote(expired);
        const pending = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.refreshUsage).mockReturnValueOnce(pending.promise);
        render(<CodexModelsFooterEntry controller={new OpenAICodexController(api)} locale="en" text={text} />);
        const gear = settingsButton(await screen.findByTestId('openai-hub-models-footer-work'));
        act(() => gear.focus());
        fireEvent.click(gear);
        const card = within(screen.getByTestId('dsh-modal-card'));
        const signIn = card.getByRole('button', { name: 'Sign in' });
        fireEvent.click(card.getByRole('button', { name: text('refreshUsage') }));
        expect(signIn.hasAttribute('disabled')).toBe(true);
        await act(async () => {
            pending.resolve(expired);
        });
        act(() => signIn.focus());
        fireEvent.click(signIn);
        expect(screen.getByText('Sign in: work')).toBeTruthy();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(within(screen.getByTestId('dsh-modal-card')).getByRole('button', { name: 'Sign in' }));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(gear);
    });
    it('shows account authorization errors and supports reauthentication or deletion', async () => {
        const failedAccount = { ...account('failed'), loggedIn: false, usageStatus: 'error' as const };
        const failedSnapshot = { ...snapshot, accounts: [failedAccount] };
        const waitingSnapshot = {
            ...failedSnapshot,
            status: 'waiting' as const,
            deviceCode: 'ABCD-EFGH',
            verificationUri: 'https://auth.openai.com/'
        };
        const api = makeRemote(failedSnapshot);
        vi.mocked(api.snapshot).mockResolvedValueOnce(failedSnapshot).mockResolvedValue(waitingSnapshot);
        vi.mocked(api.startLogin).mockResolvedValueOnce(waitingSnapshot);
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const panel = await screen.findByTestId('openai-hub-models-footer-failed');
        expect(within(panel).getByText('Authorization required.')).toBeTruthy();
        fireEvent.click(within(panel).getByRole('button', { name: 'Sign in' }));
        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).getByText('Sign in: failed')).toBeTruthy();
        expect(within(dialog).getByText('Sign in to the existing account failed. Its settings will be kept.')).toBeTruthy();
        expect(within(dialog).queryByLabelText('Provider ID')).toBeNull();
        expect(
            within(dialog)
                .getAllByRole('button')
                .slice(-2)
                .map(button => button.textContent)
        ).toEqual(['Cancel', 'Sign in']);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in' }));
        await waitFor(() =>
            expect(api.startLogin).toHaveBeenCalledWith({ accountLabel: 'failed', authMethod: 'device-code', reauthenticate: true })
        );
        fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(api.cancelLogin).toHaveBeenCalledOnce());
        const emptySnapshot = { ...snapshot, accounts: [] };
        vi.mocked(api.snapshot).mockResolvedValue(emptySnapshot);
        vi.mocked(api.deleteAccount).mockResolvedValueOnce(emptySnapshot);
        const deleteButton = within(panel).getByTestId('dsh-icon-button');
        expect(deleteButton.querySelector('svg')).toBeTruthy();
        fireEvent.pointerEnter(deleteButton);
        expect(await screen.findByText('Delete account')).toBeTruthy();
        fireEvent.click(deleteButton);
        const deleteDialog = await screen.findByTestId('dsh-modal-card');
        expect(within(deleteDialog).getByText('Delete this account and its settings?')).toBeTruthy();
        expect(
            within(deleteDialog)
                .getAllByRole('button')
                .slice(-2)
                .map(button => button.textContent)
        ).toEqual(['Cancel', 'Delete account']);
        fireEvent.click(within(deleteDialog).getByRole('button', { name: 'Delete account' }));
        await waitFor(() => expect(api.deleteAccount).toHaveBeenCalledWith({ accountLabel: 'failed' }));
        await waitFor(() => expect(screen.queryByTestId('openai-hub-models-footer-failed')).toBeNull());
    });
    it('cancels login when the dialog closes before the start request settles', async () => {
        const failedAccount = { ...account('failed'), loggedIn: false, usageStatus: 'error' as const };
        const failedSnapshot = { ...snapshot, accounts: [failedAccount] };
        const pendingStart = Promise.withResolvers<OpenAICodexSnapshot>();
        const api = makeRemote(failedSnapshot);
        vi.mocked(api.startLogin).mockReturnValue(pendingStart.promise);
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const panel = await screen.findByTestId('openai-hub-models-footer-failed');
        fireEvent.click(within(panel).getByRole('button', { name: 'Sign in' }));
        const dialog = await screen.findByTestId('dsh-modal-card');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in' }));
        await waitFor(() => expect(api.startLogin).toHaveBeenCalledOnce());
        const cancelButton = within(dialog).getByRole('button', { name: 'Cancel' });
        expect(cancelButton.getAttribute('disabled')).toBeNull();
        fireEvent.click(cancelButton);
        await waitFor(() => expect(api.cancelLogin).toHaveBeenCalledOnce());
        await act(async () => pendingStart.resolve(failedSnapshot));
        expect(screen.queryByTestId('dsh-modal-card')).toBeNull();
    });

    it.each(['light', 'dark'] as const)('uses compact account names, actual limits and a live count in %s mode', async theme => {
        document.documentElement.setAttribute('data-theme', theme);
        const weekly = { name: 'Codex', usedPercent: 50, windowSeconds: 604800, resetAt: 0 };
        const home = { ...account('openai-home'), displayName: 'home', usageLimits: [{ ...weekly, windowSeconds: 18000 }, weekly] };
        const work = { ...account('work'), displayName: 'work', authMethod: 'browser-oauth' as const, usageLimits: [weekly] };
        const api = makeRemote({ ...snapshot, accounts: [home, work] });
        const controller = new OpenAICodexController(api);
        const ru = translateOpenAICodex.bind(undefined, 'ru');
        render(<CodexModelsFooterEntry controller={controller} locale="ru" text={ru} />);
        const first = await screen.findByTestId('openai-hub-models-footer-openai-home');
        const second = screen.getByTestId('openai-hub-models-footer-work');
        expect(screen.queryByRole('heading')).toBeNull();
        expect(screen.getByRole('button', { name: 'Добавить аккаунт (2)' })).toBeTruthy();
        expect(within(first).getByText('home').nextElementSibling?.textContent).toBe('openai-home');
        expect(within(second).getAllByText('work')).toHaveLength(1);
        expect(first.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(2);
        expect(second.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(1);
        fireEvent.click(settingsButton(second));
        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).getAllByText('work')).toHaveLength(1);
        expect(within(dialog).queryByText(ru('fiveHourLimit'))).toBeNull();
        expect(within(dialog).getByText(ru('weeklyLimit'))).toBeTruthy();
        fireEvent.click(within(dialog).getByRole('button', { name: ru('close') }));
        fireEvent.click(settingsButton(first));
        expect(within(screen.getByRole('dialog')).getByText('home')).toBeTruthy();
        expect(screen.getByText(ru('fiveHourLimit'))).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: ru('editModels') }));
        expect(screen.getByText(`${ru('models')} - home`)).toBeTruthy();
        const longName = 'ОченьДлинноеИмя'.repeat(8);
        vi.mocked(api.snapshot).mockResolvedValueOnce({ ...snapshot, accounts: [{ ...work, displayName: longName }] });
        await act(() => controller.load());
        expect(screen.getByText(longName)).toBeTruthy();
        expect(settingsButton(second)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Добавить аккаунт' })).toBeTruthy();
        vi.mocked(api.snapshot).mockResolvedValueOnce({ ...snapshot, accounts: [] });
        await act(() => controller.load());
        expect(screen.getByRole('button', { name: 'Добавить аккаунт' })).toBeTruthy();
        expect(screen.queryByRole('heading')).toBeNull();
    });

    it('shows one information panel per account and opens only that account settings modal', async () => {
        const api = makeRemote(snapshot),
            controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        expect(await screen.findByTestId('openai-hub-models-footer-alpha')).toBeTruthy();
        expect(screen.getByTestId('openai-hub-models-footer-beta')).toBeTruthy();
        const alphaPanel = screen.getByTestId('openai-hub-models-footer-alpha');
        fireEvent.click(settingsButton(alphaPanel));
        const accountDialog = await screen.findByTestId('dsh-modal-card');
        expect(within(accountDialog).getByText('alpha')).toBeTruthy();
        expect(within(accountDialog).getByTestId('openai-hub-account-alpha')).toBeTruthy();
        expect(within(accountDialog).queryByTestId('openai-hub-account-beta')).toBeNull();
        fireEvent.click(within(accountDialog).getByRole('button', { name: 'Edit models' }));
        await screen.findByText('Available models - alpha');
        const modelDialog = screen.getAllByTestId('dsh-modal-card').at(-1);
        if (!modelDialog) throw new Error('Model editor missing');
        expect(
            within(modelDialog)
                .getAllByRole('button')
                .slice(-2)
                .map(button => button.textContent)
        ).toEqual(['Cancel', 'Save']);
        fireEvent.click(within(modelDialog).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.saveModels).toHaveBeenCalledWith({ accountLabel: 'alpha', models: account('alpha').models }));
        expect(api.refreshCatalog).not.toHaveBeenCalled();
        expect(api.refreshUsage).not.toHaveBeenCalled();
    });
    it.each([
        ['en', 18_000, '5-hour limit'],
        ['ru', 18_000, 'Лимит на 5 часов'],
        ['en', 3600, 'Hourly limit'],
        ['ru', 3600, 'Часовой лимит'],
        ['en', 86_400, 'Daily limit'],
        ['en', 7200, 'Extra']
    ] as const)('shows only the supplied window in the list and settings (%s, %i s)', async (locale, windowSeconds, label) => {
        const partial: AccountSnapshot = {
            ...account('partial'),
            usageLimits: [{ name: windowSeconds === 7200 ? 'Extra' : 'Codex', usedPercent: 90, windowSeconds, resetAt: 0 }]
        };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [partial] }));
        const t = translateOpenAICodex.bind(undefined, locale);
        render(<CodexModelsFooterEntry controller={controller} locale={locale} text={t} />);
        const row = await screen.findByTestId('openai-hub-models-footer-partial');
        const value = '10%';
        expect(row.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(1);
        expect(within(row).getByText(value)).toBeTruthy();
        expect(within(row).queryByText(t('quotaNoData'))).toBeNull();
        fireEvent.click(settingsButton(row));
        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(dialog.querySelectorAll(`.${styles.quotaItem}`)).toHaveLength(1);
        expect(within(dialog).getByText(label)).toBeTruthy();
        expect(within(dialog).getByText(value)).toBeTruthy();
        expect(within(dialog).queryByText(t('weeklyLimit'))).toBeNull();
        expect(within(dialog).queryByText(t('quotaNoData'))).toBeNull();
    });
    it.each(['idle', 'error'] as const)('shows missing weekly data without fabricating a quota in %s state', async usageStatus => {
        const empty: AccountSnapshot = { ...account('empty'), usageStatus };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [empty] }));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-empty')));

        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).getByText('Weekly limit')).toBeTruthy();
        expect(within(dialog).getByText('No data')).toBeTruthy();
        expect(within(dialog).queryByText('0%')).toBeNull();
        expect(within(dialog).queryByText(/^Credits:/)).toBeNull();
        expect(dialog.querySelectorAll(`.${styles.quotaItem} div[data-size]`)).toHaveLength(0);
    });
    it.each([
        { balance: '12.50', unlimited: false, expected: 'Credits: 12.5' },
        { balance: '0', unlimited: false, expected: 'Credits: 0' },
        { balance: '', unlimited: true, expected: 'Credits: Unlimited' }
    ])('shows $expected without limit windows', async ({ balance, unlimited, expected }) => {
        const withCredits = { ...account('work'), usageCredits: balance, usageCreditsUnlimited: unlimited };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [withCredits] }));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-work')));

        const usage = within(await screen.findByTestId('openai-hub-usage-work'));
        expect(usage.getByText('No data')).toBeTruthy();
        expect(usage.getByText(expected)).toBeTruthy();
    });
    it('keeps a known exhausted weekly limit at 0%', async () => {
        const exhausted: AccountSnapshot = {
            ...account('exhausted'),
            usageLimits: [{ name: 'Codex', usedPercent: 100, windowSeconds: 604_800, resetAt: 0 }]
        };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [exhausted] }));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-exhausted')));

        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).getByText('Weekly limit')).toBeTruthy();
        expect(within(dialog).getByText('0%')).toBeTruthy();
        expect(within(dialog).queryByText('No data')).toBeNull();
        expect(dialog.querySelectorAll(`.${styles.quotaItem} div[data-size]`)).toHaveLength(1);
    });
    it('distinguishes missing footer quota from cached quota after a usage error', async () => {
        const noData = { ...account('empty'), usageStatus: 'idle' as const };
        const emptyController = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [noData] }));
        render(<CodexModelsFooterEntry controller={emptyController} locale="en" text={text} />);
        const emptyFooter = await screen.findByTestId('openai-hub-models-footer-empty');
        expect(emptyFooter.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(0);
        expect(within(emptyFooter).getByText('No data')).toBeTruthy();
        expect(screen.queryByText('Loading usage...')).toBeNull();
        cleanup();

        const previous = {
            ...account('cached'),
            usageStatus: 'error' as const,
            usageLimits: [
                { name: 'Codex', usedPercent: 0, windowSeconds: 18_000, resetAt: Date.now() + 3_600_000 },
                { name: 'Codex', usedPercent: 7, windowSeconds: 604_800, resetAt: Date.now() + 7_200_000 }
            ]
        };
        const controller = new OpenAICodexController(makeRemote({ ...snapshot, accounts: [previous] }));
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const cachedFooter = await screen.findByTestId('openai-hub-models-footer-cached');
        expect(cachedFooter.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(2);
        expect(within(cachedFooter).getByText('100%')).toBeTruthy();
        expect(within(cachedFooter).getByText('93%')).toBeTruthy();
        fireEvent.click(settingsButton(cachedFooter));
        const accountErrorDialog = await screen.findByTestId('dsh-modal-card');
        const charts = accountErrorDialog.querySelectorAll(`.${styles.quotaItem} div[data-size]`);
        expect([...charts].map(chart => chart.getAttribute('style'))).toEqual([
            expect.stringContaining('--dsh-progress-value: 100%'),
            expect.stringContaining('--dsh-progress-value: 93%')
        ]);
        expect(screen.queryByText('Loading usage...')).toBeNull();
    });
    it('reorders model rows without refreshing an already loaded catalog', async () => {
        const alpha = {
            ...account('alpha'),
            models: [
                { id: 'model-one', name: 'First', enabled: true },
                { id: 'model-two', name: 'Second', enabled: true }
            ]
        };
        const api = makeRemote({ ...snapshot, accounts: [alpha] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        const accountDialog = await screen.findByTestId('dsh-modal-card');
        fireEvent.click(within(accountDialog).getByRole('button', { name: 'Edit models' }));
        const modelList = await screen.findByTestId('openai-hub-modal-scroll-body-alpha');
        const rows = within(modelList).getAllByRole('listitem');
        const listStyles = readFileSync(resolve(import.meta.dirname, '../src/client/features/settings/codexStyles.module.scss'), 'utf8');
        expect(modelList.querySelector('table')).toBeNull();
        expect(listStyles).toMatch(/\.modelList\s*\{[^}]*display:\s*flex/);
        expect(listStyles).toMatch(/\.modelRow\s*\{[^}]*display:\s*flex/);
        expect(rows).toHaveLength(2);
        expect(within(modelList).getByText('model-one')).toBeTruthy();
        expect(within(modelList).getByText('model-two')).toBeTruthy();
        const firstName = within(modelList).getByDisplayValue('First');
        fireEvent.change(firstName, { target: { value: '' } });
        expect(firstName).toHaveProperty('placeholder', 'model-one');
        const grip = rows[0]?.querySelector('button[draggable]');
        if (!grip) throw new Error('Model drag grip missing');
        fireEvent.keyDown(grip, { key: 'ArrowDown' });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() =>
            expect(api.saveModels).toHaveBeenCalledWith({
                accountLabel: 'alpha',
                models: [
                    { id: 'model-two', name: 'Second', enabled: true },
                    { id: 'model-one', name: '', enabled: true }
                ]
            })
        );
        expect(api.refreshCatalog).not.toHaveBeenCalled();
    });
    it('keeps actions outside a long list, protects the last enabled model and discards edits on cancel and Escape', async () => {
        const models = Array.from({ length: 60 }, (_, index) => ({ id: `id-${index}`, name: `Name ${index}`, enabled: index === 59 }));
        const api = makeRemote({ ...snapshot, accounts: [{ ...account('alpha'), models }] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        for (const action of ['cancel', 'escape', 'save']) {
            fireEvent.click(await screen.findByRole('button', { name: 'Edit models' }));
            const list = screen.getByTestId('openai-hub-modal-scroll-body-alpha');
            expect(screen.getAllByTestId('dsh-modal-card')).toHaveLength(1);
            const save = screen.getByRole('button', { name: 'Save' });
            expect(list.contains(save)).toBe(false);
            const footer = screen.getByTestId('openai-hub-modal-footer');
            expect(footer.contains(save)).toBe(true);
            expect(footer.parentElement?.classList).toContain(styles.editorFooter);
            expect(list.parentElement?.classList).toContain(styles.modalContent);
            expect(screen.getByText('Available models - alpha').parentElement?.classList).toContain(styles.modalHeader);
            const field = within(list).getByLabelText('id-59');
            expect(field).toHaveProperty('value', 'Name 59');
            const last = within(list).getAllByRole('checkbox').at(-1);
            expect(last).toHaveProperty('disabled', true);
            act(() => field.focus());
            fireEvent.change(field, { target: { value: 'Name 0' } });
            expect(field.nextElementSibling?.textContent).toBe(text('duplicateModel'));
            expect(save).toHaveProperty('disabled', true);
            if (action === 'cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
            else if (action === 'escape') fireEvent.keyDown(field, { key: 'Escape' });
            else {
                expect(api.saveModels).not.toHaveBeenCalled();
                fireEvent.change(field, { target: { value: 'Last' } });
                expect(save).toHaveProperty('disabled', false);
                fireEvent.click(save);
                const grip = within(list).getAllByRole('button').at(-1);
                expect(grip).toHaveProperty('disabled', true);
                expect(grip).toHaveProperty('draggable', false);
                expect(save.textContent).toBe(text('working'));
            }
        }
        await waitFor(() => expect(api.saveModels).toHaveBeenCalledTimes(1));
    });
    it('tracks all conflicting names through changes, reordering, language switches and a host refusal', async () => {
        const alpha = {
            ...account('alpha'),
            models: [
                { id: 'one', name: ' Shared ', enabled: true },
                { id: 'two', name: 'Shared', enabled: false },
                { id: 'three', name: 'one', enabled: true }
            ]
        };
        const initial = { ...snapshot, accounts: [alpha, account('beta')] };
        const api = makeRemote(initial);
        const controller = new OpenAICodexController(api);
        const view = (locale: 'ru' | 'en') => (
            <CodexModelsFooterEntry controller={controller} locale={locale} text={translateOpenAICodex.bind(undefined, locale)} />
        );
        const { rerender } = render(view('en'));
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        fireEvent.click(await screen.findByRole('button', { name: 'Edit models' }));
        const list = await screen.findByTestId('openai-hub-modal-scroll-body-alpha');
        const first = within(list).getByDisplayValue(' Shared ', { trim: false });
        const second = within(list).getByDisplayValue('Shared', { trim: false });
        const third = within(list).getByDisplayValue('one');
        const save = screen.getByRole('button', { name: 'Save' });
        const change = (field: HTMLElement, value: string) => {
            expect(list.contains(field)).toBe(true);
            fireEvent.change(field, { target: { value } });
        };
        const errors = (fields: HTMLElement[], message = text('duplicateModel')) => {
            expect(screen.queryAllByText(message)).toHaveLength(fields.length);
            for (const input of fields) {
                expect(input.dataset.invalid).toBe('true');
                expect(input.nextElementSibling?.textContent).toBe(message);
            }
            expect(save).toHaveProperty('disabled', fields.length > 0);
            expect(screen.queryByText(text('modelsSaveFailed', { name: 'alpha' }))).toBeNull();
            expect(document.querySelector('aside')).toBeNull();
        };
        errors([first, second]);
        fireEvent.click(save);
        expect(api.saveModels).not.toHaveBeenCalled();
        change(third, 'Shared');
        errors([first, second, third]);
        change(third, 'one');
        change(first, '');
        errors([first, third]);
        const grip = list.querySelector('button[draggable]');
        if (!grip) throw new Error('Missing grip');
        fireEvent.keyDown(grip, { key: 'ArrowDown' });
        rerender(view('ru'));
        errors([first, third], 'Имя уже используется в этом аккаунте.');
        rerender(view('en'));
        change(third, 'shared');
        errors([]);
        vi.mocked(api.saveModels).mockResolvedValueOnce({ ...initial, duplicateModelIds: ['two', 'three'] });
        fireEvent.click(save);
        await waitFor(() => errors([second, third]));
        expect(first).toHaveProperty('value', '');
        change(third, 'Model');
        errors([]);
        fireEvent.click(save);
        await waitFor(() => expect(list.isConnected).toBe(false));
        expect(api.saveModels).toHaveBeenCalledTimes(2);
    });
    it.each([undefined, 0, 3])('reopens reset details with cached count %s without fetching usage or offering a card', async count => {
        const cached = { ...account('alpha'), autoRefreshLimits: true, usageResetCredits: count, usageStatus: 'idle' as const };
        const api = makeRemote({ ...snapshot, accounts: [cached] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const settings = settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha'));
        for (let visit = 0; visit < 2; visit++) {
            fireEvent.click(settings);
            const dialog = await screen.findByTestId('dsh-modal-card');
            expect(within(dialog).getByText(`${text('resetAvailable')}: ${count ?? text('usageUnavailable')}`)).toBeTruthy();
            expect(within(dialog).queryByText(text('resetUse'))).toBeNull();
            fireEvent.keyDown(dialog, { key: 'Escape' });
        }
        expect(api.refreshUsage).not.toHaveBeenCalled();
        expect(api.refreshCatalog).not.toHaveBeenCalled();
    });
    it('merges a new zero reset count separately from the unchanged usage timestamp on toggle', async () => {
        const initial = {
            ...account('alpha'),
            usageResetCredits: 3,
            usageUpdatedAt: 11,
            usageCredits: '6',
            resetCards: [{ id: 'old' }],
            resetCardsStatus: 'ready' as const
        };
        const api = makeRemote({ ...snapshot, accounts: [initial] });
        const controller = new OpenAICodexController(api);
        await controller.load();
        const next = {
            ...account('alpha'),
            autoRefreshLimits: true,
            usageUpdatedAt: 11,
            usageResetCredits: 0,
            resetCardsStatus: 'error' as const
        };
        vi.mocked(api.updateAccount).mockResolvedValueOnce({ ...snapshot, accounts: [next] });
        await controller.updateAccount('alpha', 'alpha', true);
        expect(controller.getSnapshot().snapshot?.accounts[0]).toMatchObject({
            usageResetCredits: 0,
            usageCredits: '6',
            resetCards: [],
            resetCardsStatus: 'error'
        });
    });
    it('polls until the full catalog replaces fallback models', async () => {
        const fallbackAccount = { ...account('alpha'), catalogStatus: 'fallback' as const },
            readyAccount = {
                ...account('alpha'),
                models: [
                    { id: 'model-one', name: 'Model One', enabled: true },
                    { id: 'model-two', name: 'Model Two', enabled: true }
                ],
                catalogStatus: 'ready' as const
            },
            fallback = { ...snapshot, accounts: [fallbackAccount] },
            ready = { ...snapshot, accounts: [readyAccount] },
            api = makeRemote(fallback),
            snapshotCallCount = () => vi.mocked(api.snapshot).mock.calls.length;
        vi.mocked(api.snapshot).mockImplementation(async () => (snapshotCallCount() > 1 ? ready : fallback));
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        expect(await screen.findByText('Loading the full model list...')).toBeTruthy();
        await waitFor(() => expect(screen.getByText('Models: 2/2')).toBeTruthy(), { timeout: 4000 });
        expect(screen.queryByText('Loading the full model list...')).toBeNull();
    });
    it('shows remaining quota, model count, automatic refresh, and restored footer order', async () => {
        const alpha = {
            ...account('alpha'),
            models: Array.from({ length: 7 }, (_, index) => ({
                id: `model-${index + 1}`,
                name: `Model ${index + 1}`,
                enabled: index < 3
            })),
            usageLimits: [{ name: 'Codex', usedPercent: 1, windowSeconds: 18000, resetAt: Date.now() + 5 * 60 * 60 * 1000 }],
            usageUpdatedAt: Date.now()
        };
        const api = makeRemote({ ...snapshot, accounts: [alpha] });
        vi.mocked(api.updateAccount).mockResolvedValueOnce({ ...snapshot, accounts: [{ ...alpha, autoRefreshLimits: true }] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        expect(await screen.findByText('Models: 3/7')).toBeTruthy();
        const toggle = document.querySelector('button[data-checked]');
        if (!toggle) throw new Error('Auto-refresh toggle missing');
        expect(toggle.getAttribute('data-checked')).toBe('false');
        expect(screen.getByText('99%')).toBeTruthy();
        fireEvent.pointerEnter(toggle);
        expect((await screen.findByText(text('autoRefreshTooltip'))).textContent).toContain(
            'Refresh limits every 5 minutes while account settings or a chat using this account is open. If the selected model has less than 25% left, refresh every minute.'
        );
        fireEvent.click(toggle);
        await waitFor(() => expect(toggle.getAttribute('data-checked')).toBe('true'));
        expect(api.updateAccount).toHaveBeenCalledWith({ accountLabel: 'alpha', newLabel: 'alpha', autoRefreshLimits: true });
        expect(api.snapshot).toHaveBeenCalledOnce();
        expect(api.refreshUsage).not.toHaveBeenCalled();
        expect(screen.getByText('99%')).toBeTruthy();
        fireEvent.click(settingsButton(screen.getAllByTestId(/^openai-hub-models-footer-/)[0] ?? document.body));
        const accountDialog = await screen.findByTestId('dsh-modal-card');
        const chart = accountDialog.querySelector(`.${styles.quotaItem} div[data-size]`);
        if (!chart) throw new Error('Quota chart missing');
        expect(within(accountDialog).getByText('5-hour limit')).toBeTruthy();
        expect(within(accountDialog).getByText('99%')).toBeTruthy();
        fireEvent.pointerEnter(chart);
        expect(screen.queryByText('5-hour limit: 99%')).toBeNull();
        fireEvent.pointerLeave(chart);
        const reset = within(accountDialog).getByRole('button', { name: /Resets in/ });
        fireEvent.pointerEnter(reset);
        expect(await screen.findByText(new Date(alpha.usageLimits[0]?.resetAt ?? 0).toLocaleString('en'))).toBeTruthy();
        fireEvent.pointerLeave(reset);
        const footer = within(accountDialog).getByTestId('openai-hub-modal-footer');
        expect(within(footer).getAllByRole('button')).toEqual([
            within(footer).getByRole('button', { name: 'Delete account' }),
            within(footer).getByRole('button', { name: 'Rename' }),
            within(footer).getByTestId('dsh-icon-button'),
            within(footer).getByRole('button', { name: 'Edit models' })
        ]);
    });
    it('refreshes the model catalog from the icon button with a tooltip', async () => {
        const api = makeRemote({ ...snapshot, accounts: [account('alpha')] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        const footer = within(await screen.findByTestId('dsh-modal-card')).getByTestId('openai-hub-modal-footer');
        const refresh = within(footer).getByTestId('dsh-icon-button');

        expect(refresh.hasAttribute('title')).toBe(false);
        expect(refresh.textContent).toBe('');
        fireEvent.focus(refresh);
        expect(await screen.findByText('Refresh models')).toBeTruthy();
        fireEvent.click(refresh);

        await waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledWith({ accountLabel: 'alpha' }));
    });
    it('confirms reset cards with a per-account idempotency request', async () => {
        const alpha = { ...account('alpha'), resetCards: [{ id: 'credit-1' }], resetCardsStatus: 'ready' as const };
        const api = makeRemote({ ...snapshot, accounts: [alpha] }),
            controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        const accountDialog = await screen.findByTestId('dsh-modal-card');
        fireEvent.click(within(accountDialog).getByRole('button', { name: 'Reset limit' }));
        const confirm = await screen.findByRole('button', { name: 'Confirm reset' });
        expect(confirm.previousElementSibling?.textContent).toBe('Cancel');
        fireEvent.click(confirm);
        await waitFor(() => expect(api.consumeReset).toHaveBeenCalledOnce());
        expect(api.consumeReset).toHaveBeenCalledWith(
            expect.objectContaining({ accountLabel: 'alpha', creditId: 'credit-1', confirmed: true })
        );
    });
    it('isolates stored retries when another account has the same label and card ID', async () => {
        const original = {
            ...account('alpha'),
            resetScope: crypto.randomUUID(),
            resetCards: [{ id: 'shared' }],
            resetCardsStatus: 'ready' as const
        };
        const api = makeRemote({ ...snapshot, accounts: [original] });
        vi.mocked(api.consumeReset).mockResolvedValueOnce({ ...snapshot, accounts: [{ ...original, resetResult: 'unknown' }] });
        const open = async (controller: OpenAICodexController) => {
            const view = render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
            fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
            return view;
        };
        const first = await open(new OpenAICodexController(api));
        fireEvent.click(screen.getByText(text('resetUse')));
        fireEvent.click(screen.getByText(text('confirm')));
        await screen.findByText(text('resetRetry'));
        first.unmount();
        const restored = new OpenAICodexController(api);
        await open(restored);
        expect(screen.getByText(text('resetRetry'))).toBeTruthy();
        const replacement = { ...original, resetScope: crypto.randomUUID() };
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [replacement] });
        await act(async () => restored.load());
        expect(screen.queryByText(text('resetRetry'))).toBeNull();
        expect(screen.getByText(text('resetUse'))).toBeTruthy();
        expect(api.consumeReset).toHaveBeenCalledOnce();
    });
    it('does not direct the user to retry a lost POST response on a different account', async () => {
        const original = { ...account('alpha'), resetCards: [{ id: 'credit-1' }], resetCardsStatus: 'ready' as const };
        const api = makeRemote({ ...snapshot, accounts: [original] });
        const controller = new OpenAICodexController(api);
        vi.mocked(api.consumeReset).mockResolvedValueOnce({ ...snapshot, accounts: [account('alpha')], resetOutcome: 'unknown' });
        render(<NotificationHost locale="en" />);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        fireEvent.click(screen.getByText(text('resetUse')));
        fireEvent.click(screen.getByText(text('confirm')));
        expect(await screen.findByText(text('resetUnknownChanged', { name: 'alpha' }))).toBeTruthy();
        expect(screen.queryByText(text('resetRetry'))).toBeNull();
        expect(controller.pendingResets.get('alpha')).toBeUndefined();
        expect(api.consumeReset).toHaveBeenCalledOnce();
    });
    it('does not replay an uncertain reset until the same card is confirmed again after an ID change', async () => {
        const original = { ...account('alpha'), resetCards: [{ id: 'credit-1' }, { id: 'credit-2' }], resetCardsStatus: 'ready' as const };
        const api = makeRemote({ ...snapshot, accounts: [original] });
        const controller = new OpenAICodexController(api);
        const renamed = { ...original, accountLabel: 'office', resetCards: [{ id: 'credit-1' }] };
        vi.mocked(api.consumeReset)
            .mockResolvedValueOnce({ ...snapshot, accounts: [{ ...original, resetResult: 'unknown' }] })
            .mockResolvedValueOnce({ ...snapshot, accounts: [{ ...renamed, resetResult: 'reset' }] });
        vi.mocked(api.updateAccount).mockResolvedValueOnce({ ...snapshot, accounts: [renamed] });
        render(<NotificationHost locale="en" />);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        fireEvent.click(screen.getByTestId('dsh-select-trigger'));
        fireEvent.click(screen.getByText(`2. ${text('expiresUnknown')}`));
        fireEvent.click(screen.getByText(text('resetUse')));
        expect(api.consumeReset).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText(text('confirm')));
        expect(await screen.findByText(text('resetRetry'))).toBeTruthy();
        expect(screen.getAllByText(text('resetPending', { name: 'alpha' }))).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
        const firstRequest = vi.mocked(api.consumeReset).mock.calls[0]?.[0];
        expect(firstRequest).toMatchObject({
            accountLabel: 'alpha',
            creditId: 'credit-2',
            confirmed: true,
            idempotencyKey: expect.any(String)
        });
        expect(screen.queryByText(text('resetUse'))).toBeNull();
        expect(screen.queryByTestId('dsh-select-trigger')).toBeNull();
        fireEvent.click(screen.getByText(text('rename')));
        fireEvent.change(screen.getByLabelText(text('accountLabel')), { target: { value: 'office' } });
        fireEvent.click(screen.getByText(text('save')));
        await screen.findByTestId('openai-hub-account-office');
        fireEvent.keyDown(document, { key: 'Escape' });
        const opener = settingsButton(screen.getByTestId('openai-hub-models-footer-office'));
        expect(document.activeElement).toBe(opener);
        fireEvent.click(opener);
        fireEvent.click(screen.getByText(text('resetRetry')));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(api.consumeReset).toHaveBeenCalledOnce();
        fireEvent.click(screen.getByText(text('resetRetry')));
        fireEvent.click(screen.getByText(text('confirm')));
        expect(await screen.findByText(text('resetSuccess', { name: 'office' }))).toBeTruthy();
        expect(api.consumeReset).toHaveBeenCalledTimes(2);
        expect(api.consumeReset).toHaveBeenLastCalledWith({ ...firstRequest, accountLabel: 'office' });
        expect(controller.pendingResets.get('office')).toBeUndefined();
    });
    it('moves by drag and arrow keys, keeps focus on the grip and returns it to the correct opener', async () => {
        const models = ['one', 'two', 'three'].map(id => ({ id, name: id, enabled: id !== 'two' }));
        const api = makeRemote({ ...snapshot, accounts: [{ ...account('alpha'), models }] });
        render(<CodexModelsFooterEntry controller={new OpenAICodexController(api)} locale="en" text={text} />);
        const gear = settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha'));
        act(() => gear.focus());
        fireEvent.click(gear);
        fireEvent.click(screen.getByText(text('editModels')));
        const list = screen.getByRole('list');
        const grips = () => Array.from(list.querySelectorAll<HTMLButtonElement>('button[data-model]'));
        const grip = grips()[0];
        const target = screen.getAllByRole('listitem')[2];
        if (!grip || !target) throw new Error('Missing model rows');
        expect(grip.hasAttribute('title')).toBe(false);
        fireEvent.pointerEnter(grip);
        expect(screen.getByText(text('moveModel'))).toBeTruthy();
        fireEvent.pointerLeave(grip);
        expect(screen.queryByText(text('moveModel'))).toBeNull();
        const data = new Map<string, string>();
        const dataTransfer = { setData: (key: string, value: string) => data.set(key, value), getData: (key: string) => data.get(key) };
        fireEvent.dragStart(grip, { dataTransfer });
        fireEvent.dragOver(target, { dataTransfer });
        fireEvent.drop(target, { dataTransfer });
        const order = () => grips().map(button => button.dataset.model);
        expect(order()).toEqual(['two', 'three', 'one']);
        expect(document.activeElement).toBe(grip);
        fireEvent.keyDown(grip, { key: 'ArrowUp' });
        expect(order()).toEqual(['two', 'one', 'three']);
        expect(document.activeElement).toBe(grip);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(screen.getByText(text('editModels')));
        fireEvent.click(screen.getByText(text('rename')));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(screen.getByText(text('rename')));
        fireEvent.click(screen.getByText(text('deleteAccount')));
        expect(screen.getAllByTestId('dsh-modal-card')).toHaveLength(1);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(screen.getByText(text('deleteAccount')));
        expect(api.deleteAccount).not.toHaveBeenCalled();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(gear);
        expect(api.saveModels).not.toHaveBeenCalled();
    });
    it('submits the pasted localhost callback without logging its contents', async () => {
        const waiting = {
            ...snapshot,
            accounts: [],
            status: 'waiting' as const,
            verificationUri: 'https://auth.openai.com/oauth',
            callbackUrlRequested: true
        };
        const api = makeRemote(waiting);
        const controller = new OpenAICodexController(api);
        const callbackUrl = 'http://localhost:1455/auth/callback?code=synthetic-code&state=synthetic-state';
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Add account' }));
        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).getByRole('link', { name: 'Open verification page' }).getAttribute('href')).toBe(waiting.verificationUri);
        expect(within(dialog).getByText('Or scan the QR code').nextElementSibling?.tagName).toBe('svg');
        fireEvent.change(within(dialog).getByLabelText('Paste the full redirect URL'), { target: { value: callbackUrl } });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Complete sign-in' }));
        await waitFor(() => expect(api.submitCallbackUrl).toHaveBeenCalledWith({ url: callbackUrl }));
        expect(api.startLogin).not.toHaveBeenCalled();
    });
    it('polls an open login only once per second and releases the timer on cancel', async () => {
        const waiting = { ...snapshot, status: 'waiting' as const, deviceCode: 'DEMO-0000' };
        const api = makeRemote(snapshot);
        vi.mocked(api.startLogin).mockResolvedValueOnce(waiting);
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(await screen.findByText('Add account (2)'));
        fireEvent.change(screen.getByLabelText(text('accountLabel')), { target: { value: 'new' } });
        vi.mocked(api.snapshot).mockResolvedValue(waiting);
        vi.useFakeTimers();
        try {
            await act(async () => {
                fireEvent.click(screen.getByText(text('login')));
            });
            expect(screen.getByText('DEMO-0000')).toBeTruthy();
            vi.mocked(api.snapshot).mockClear();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5100);
            });
            expect(api.snapshot).toHaveBeenCalledTimes(5);
            await act(async () => {
                fireEvent.click(screen.getByText(text('cancel')));
            });
            expect(api.cancelLogin).toHaveBeenCalledOnce();
            vi.mocked(api.snapshot).mockClear();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5100);
            });
            expect(api.snapshot).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
    it('keeps the login dialog open through the device challenge and displays a later failure', async () => {
        const empty = { ...snapshot, accounts: [], status: 'idle' as const },
            api = makeRemote(empty),
            controller = new OpenAICodexController(api);
        let submitted = false,
            finished = false;
        vi.mocked(api.startLogin).mockImplementationOnce(async () => {
            submitted = true;
            return {
                ...empty,
                status: 'waiting',
                deviceCode: 'TEST-CODE',
                verificationUri: 'https://auth.openai.com/codex/device'
            };
        });
        vi.mocked(api.snapshot).mockImplementation(async () =>
            submitted
                ? finished
                    ? { ...empty, status: 'error', error: 'OpenAI Hub sign-in failed' }
                    : { ...empty, status: 'waiting', deviceCode: 'TEST-CODE', verificationUri: 'https://auth.openai.com/codex/device' }
                : empty
        );
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Add account' }));
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'work' } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with ChatGPT' }));
        const dialog = await screen.findByTestId('dsh-modal-card');
        expect(within(dialog).getByText('TEST-CODE')).toBeTruthy();
        expect(within(dialog).getByRole('link').getAttribute('href')).toBe('https://auth.openai.com/codex/device');
        expect(within(dialog).queryByRole('button', { name: 'Sign in with ChatGPT' })).toBeNull();
        finished = true;
        expect(await screen.findByText('OpenAI Hub sign-in failed', {}, { timeout: 3000 })).toBeTruthy();
        expect(screen.getByTestId('dsh-modal-card')).toBeTruthy();
        expect(screen.getByDisplayValue('work')).toBeTruthy();
    });
    it('closes the login dialog after authorization succeeds', async () => {
        const empty = { ...snapshot, accounts: [], status: 'idle' as const },
            authorized = { ...snapshot, accounts: [account('work')], status: 'done' as const },
            api = makeRemote(empty),
            controller = new OpenAICodexController(api);
        let submitted = false,
            finished = false;
        vi.mocked(api.startLogin).mockImplementationOnce(async () => {
            submitted = true;
            return {
                ...empty,
                status: 'waiting',
                deviceCode: 'TEST-CODE',
                verificationUri: 'https://auth.openai.com/codex/device'
            };
        });
        vi.mocked(api.snapshot).mockImplementation(async () =>
            submitted ? (finished ? authorized : { ...empty, status: 'waiting' }) : empty
        );
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Add account' }));
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'work' } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with ChatGPT' }));
        await screen.findByText('TEST-CODE');
        expect(screen.getByTestId('dsh-modal-card')).toBeTruthy();
        finished = true;
        await waitFor(() => expect(screen.queryByTestId('dsh-modal-card')).toBeNull(), { timeout: 3000 });
        expect(controller.getSnapshot().snapshot?.accounts).toEqual([account('work')]);
    });
    it('checks an untouched form on the first login attempt without sending a request and resets on close', async () => {
        const api = makeRemote({ ...snapshot, status: 'idle', accounts: [] });
        render(<CodexSettingsPanel controller={new OpenAICodexController(api)} text={text} />);
        const add = await screen.findByRole('button', { name: text('addAccount') });
        expect(add.dataset.testid).toBe('dsh-button');
        fireEvent.click(add);
        const id = screen.getByLabelText(text('accountLabel'));
        const login = screen.getByRole('button', { name: text('login') });
        expect(id.dataset.invalid).toBeUndefined();
        expect(screen.queryByText(text('requiredLabel'))).toBeNull();
        expect(login).toHaveProperty('disabled', false);

        fireEvent.click(login);
        expect(id.nextElementSibling?.textContent).toBe(text('requiredLabel'));
        expect(id.dataset.invalid).toBe('true');
        expect(login).toHaveProperty('disabled', true);
        expect(api.startLogin).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: text('cancel') }));
        fireEvent.click(add);
        expect(screen.getByLabelText(text('accountLabel')).dataset.invalid).toBeUndefined();
        expect(screen.queryByText(text('requiredLabel'))).toBeNull();
        expect(screen.getByRole('button', { name: text('login') })).toHaveProperty('disabled', false);
    });

    it('validates an automatic ID when it changes but not when it stays empty', async () => {
        const api = makeRemote(snapshot);
        render(<CodexSettingsPanel controller={new OpenAICodexController(api)} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccountWithCount', { count: 2 }) }));
        const name = screen.getByLabelText(text('accountName'));
        const id = screen.getByLabelText(text('accountLabel'));
        const login = screen.getByRole('button', { name: text('login') });
        fireEvent.change(name, { target: { value: 'Дом' } });
        expect(id).toHaveProperty('value', '');
        expect(id.dataset.invalid).toBeUndefined();
        expect(login).toHaveProperty('disabled', false);
        fireEvent.change(name, { target: { value: 'Alpha' } });
        expect(id).toHaveProperty('value', 'alpha');
        expect(id.nextElementSibling?.textContent).toBe(text('duplicateLabel'));
        expect(login).toHaveProperty('disabled', true);
        fireEvent.change(name, { target: { value: 'Дом' } });
        expect(id.nextElementSibling?.textContent).toBe(text('requiredLabel'));
        fireEvent.change(id, { target: { value: 'home' } });
        expect(login).toHaveProperty('disabled', false);
        fireEvent.click(login);
        await waitFor(() =>
            expect(api.startLogin).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'home', displayName: 'Дом', authMethod: 'device-code' })
        );
    });

    it('checks the untouched fallback name on login even when the entered ID is available', async () => {
        const api = makeRemote({ ...snapshot, accounts: [{ ...account('alpha'), displayName: 'home' }] });
        render(<CodexSettingsPanel controller={new OpenAICodexController(api)} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccount') }));
        const name = screen.getByLabelText(text('accountName'));
        const id = screen.getByLabelText(text('accountLabel'));
        const login = screen.getByRole('button', { name: text('login') });
        fireEvent.change(id, { target: { value: 'home' } });
        expect(name.dataset.invalid).toBeUndefined();
        expect(login).toHaveProperty('disabled', false);
        fireEvent.click(login);
        expect(name.nextElementSibling?.textContent).toBe(text('duplicateName'));
        expect(id.dataset.invalid).toBeUndefined();
        expect(login).toHaveProperty('disabled', true);
        expect(api.startLogin).not.toHaveBeenCalled();
        fireEvent.change(id, { target: { value: 'work' } });
        expect(screen.queryByText(text('duplicateName'))).toBeNull();
        expect(login).toHaveProperty('disabled', false);
    });

    it('shows existing name conflicts immediately on rename', async () => {
        const api = makeRemote({ ...snapshot, accounts: [{ ...account('alpha'), displayName: 'beta' }, account('beta')] });
        render(<CodexModelsFooterEntry controller={new OpenAICodexController(api)} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        fireEvent.click(await screen.findByRole('button', { name: text('rename') }));
        const name = screen.getByLabelText(text('accountName'));
        expect(name.nextElementSibling?.textContent).toBe(text('duplicateName'));
        expect(screen.getByRole('button', { name: text('save') })).toHaveProperty('disabled', true);
        fireEvent.change(name, { target: { value: 'Home' } });
        expect(screen.getByRole('button', { name: text('save') })).toHaveProperty('disabled', false);
    });

    it('follows the name until a manual ID is entered and restores the suggestion when cleared', async () => {
        const api = makeRemote({ ...snapshot, accounts: [] });
        const controller = new OpenAICodexController(api);
        render(<CodexSettingsPanel controller={controller} text={text} />);
        fireEvent.click(await screen.findByRole('button', { name: text('addAccount') }));
        const name = screen.getByLabelText('Display name');
        const id = screen.getByLabelText('Provider ID');
        expect(screen.getAllByRole('textbox')).toEqual([name, id]);
        fireEvent.change(name, { target: { value: ' Home   Office ' } });
        expect(id).toHaveProperty('value', 'home-office');
        fireEvent.change(id, { target: { value: 'openai-home' } });
        fireEvent.change(name, { target: { value: 'Home Personal' } });
        expect(id).toHaveProperty('value', 'openai-home');
        fireEvent.change(id, { target: { value: '' } });
        expect(id).toHaveProperty('value', 'home-personal');
        fireEvent.change(name, { target: { value: 'Дом' } });
        expect(id).toHaveProperty('value', '');
        fireEvent.change(id, { target: { value: 'home' } });
        expect(screen.queryByText(text('labelWarning'))).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with ChatGPT' }));
        await waitFor(() =>
            expect(api.startLogin).toHaveBeenCalledWith(expect.objectContaining({ accountLabel: 'home', displayName: 'Дом' }))
        );
    });

    it('shows the rename hint on focus and keeps the ID on a name-only edit', async () => {
        const api = makeRemote(snapshot);
        vi.mocked(api.updateAccount).mockResolvedValueOnce({
            ...snapshot,
            accounts: [{ ...account('alpha'), displayName: 'Home' }, account('beta')]
        });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-alpha')));
        const rename = await screen.findByRole('button', { name: 'Rename' });
        fireEvent.pointerEnter(rename);
        expect(await screen.findByText(text('renameHint'))).toBeTruthy();
        fireEvent.pointerLeave(rename);
        fireEvent.keyDown(document, { key: 'Tab' });
        fireEvent.focus(rename);
        expect(await screen.findByText(text('renameHint'))).toBeTruthy();
        fireEvent.click(rename);
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Home' } });
        expect(screen.queryByText(text('labelWarning'))).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Rename' }));
        expect(screen.getByLabelText('Display name')).toHaveProperty('value', 'Home');
        expect(screen.getByLabelText('Provider ID')).toHaveProperty('value', 'alpha');
    });

    it('cancels account creation without retaining the draft', async () => {
        const api = makeRemote({ ...snapshot, accounts: [] });
        const controller = new OpenAICodexController(api);
        render(<CodexSettingsPanel controller={controller} text={text} />);
        const add = await screen.findByRole('button', { name: text('addAccount') });
        fireEvent.click(add);
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Home Office' } });
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByLabelText('Display name')).toBeNull());
        fireEvent.click(add);
        expect(screen.getByLabelText('Display name')).toHaveProperty('value', '');
        expect(screen.getByLabelText('Provider ID')).toHaveProperty('value', '');
        expect(api.startLogin).not.toHaveBeenCalled();
    });

    it.each(['Cancel', 'Escape', 'Close'])('discards an automatic ID change on %s and returns to settings', async close => {
        const api = makeRemote({ ...snapshot, accounts: [{ ...account('home-office'), displayName: 'Home Office' }] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        fireEvent.click(settingsButton(await screen.findByTestId('openai-hub-models-footer-home-office')));
        fireEvent.click(await screen.findByRole('button', { name: 'Rename' }));
        expect(screen.getByText('Rename account')).toBeTruthy();
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'My Office' } });
        expect(screen.getByLabelText('Provider ID')).toHaveProperty('value', 'my-office');
        expect(screen.getByText(text('labelWarning'))).toBeTruthy();
        if (close !== 'Escape') fireEvent.click(screen.getByRole('button', { name: close }));
        else fireEvent.keyDown(document, { key: 'Escape' });
        fireEvent.click(await screen.findByRole('button', { name: 'Rename' }));
        expect(screen.getByLabelText('Provider ID')).toHaveProperty('value', 'home-office');
        expect(screen.getByLabelText('Display name')).toHaveProperty('value', 'Home Office');
        expect(api.updateAccount).not.toHaveBeenCalled();
    });

    it.each([
        ['', 'requiredLabel'],
        ['Bad Label', 'labelStart'],
        ['a'.repeat(33), 'longLabel'],
        ['bad_id', 'labelCharacters'],
        ['beta', 'duplicateLabel']
    ] as const)('explains %s independently of the name conflict in both forms', async (value, reason) => {
        const api = makeRemote({ ...snapshot, accounts: [account('alpha'), { ...account('beta'), displayName: 'Дом' }] });
        const controller = new OpenAICodexController(api);
        render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const entry = await screen.findByTestId('openai-hub-models-footer-alpha');
        for (const action of ['login', 'save'] as const) {
            if (action === 'login') fireEvent.click(screen.getByRole('button', { name: text('addAccountWithCount', { count: 2 }) }));
            else {
                fireEvent.click(settingsButton(entry));
                fireEvent.click(await screen.findByRole('button', { name: text('rename') }));
            }
            const name = screen.getByLabelText(text('accountName'));
            const id = screen.getByLabelText(text('accountLabel'));
            const button = screen.getByRole('button', { name: text(action) });
            if (action === 'save') expect(button).toHaveProperty('disabled', false);
            fireEvent.change(name, { target: { value: ' Дом ' } });
            if (!value && action === 'login') {
                expect(name.nextElementSibling?.textContent).toBe(text('duplicateName'));
                expect(id.dataset.invalid).toBeUndefined();
                fireEvent.change(id, { target: { value: 'temporary' } });
            }
            fireEvent.change(id, { target: { value } });
            expect(name.dataset.invalid).toBe('true');
            expect(id.dataset.invalid).toBe('true');
            expect(name.nextElementSibling?.textContent).toBe(text('duplicateName'));
            expect(id.nextElementSibling?.textContent).toBe(text(reason));
            expect(button).toHaveProperty('disabled', true);
            fireEvent.click(button);
            expect(api.startLogin).not.toHaveBeenCalled();
            expect(api.updateAccount).not.toHaveBeenCalled();
            fireEvent.change(name, { target: { value: 'Другой' } });
            expect(name.dataset.invalid).toBeUndefined();
            expect(screen.queryByText(text('duplicateName'))).toBeNull();
            expect(id.nextElementSibling?.textContent).toBe(text(reason));
            expect(button).toHaveProperty('disabled', true);
            fireEvent.change(id, { target: { value: 'free' } });
            expect(id.dataset.invalid).toBeUndefined();
            expect(screen.queryByText(text(reason))).toBeNull();
            expect(name).toHaveProperty('value', 'Другой');
            expect(button).toHaveProperty('disabled', false);
            fireEvent.click(screen.getByRole('button', { name: text('cancel') }));
        }
    });

    it.each(['login', 'poll', 'rename'])('keeps the %s draft and translates server conflicts without a notification', async flow => {
        const api = makeRemote(snapshot);
        const controller = new OpenAICodexController(api);
        const conflicts = { displayName: 'duplicateName', accountLabel: 'duplicateLabel' } as const;
        const refused = { ...snapshot, status: 'error', loginErrors: conflicts } as const;
        const view = render(<CodexModelsFooterEntry controller={controller} locale="en" text={text} />);
        const entry = await screen.findByTestId('openai-hub-models-footer-alpha');
        if (flow === 'rename') {
            vi.mocked(api.updateAccount).mockResolvedValueOnce({ ...snapshot, accountErrors: conflicts });
            fireEvent.click(settingsButton(entry));
            fireEvent.click(await screen.findByRole('button', { name: text('rename') }));
        } else {
            if (flow === 'poll') {
                vi.mocked(api.startLogin).mockResolvedValueOnce({ ...snapshot, status: 'waiting' });
                vi.mocked(api.snapshot).mockResolvedValue(refused);
            } else vi.mocked(api.startLogin).mockResolvedValueOnce(refused);
            fireEvent.click(screen.getByRole('button', { name: text('addAccountWithCount', { count: 2 }) }));
        }
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Home' } });
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'manual' } });
        const action = flow === 'rename' ? 'save' : 'login';
        fireEvent.click(screen.getByRole('button', { name: text(action) }));
        expect(await screen.findByText(text('duplicateName'))).toBeTruthy();
        expect(screen.getByText(text('duplicateLabel'))).toBeTruthy();
        expect(screen.queryByText(text('loginFailed'))).toBeNull();
        expect(screen.queryByText(text('renameFailed', { name: 'alpha' }))).toBeNull();
        expect(document.querySelector('aside')).toBeNull();
        const ru = translateOpenAICodex.bind(undefined, 'ru');
        view.rerender(<CodexModelsFooterEntry controller={controller} locale="ru" text={ru} />);
        const name = screen.getByLabelText(ru('accountName'));
        const id = screen.getByLabelText(ru('accountLabel'));
        const button = screen.getByRole('button', { name: ru(action) });
        expect(name).toHaveProperty('value', 'Home');
        expect(id).toHaveProperty('value', 'manual');
        expect(name.nextElementSibling?.textContent).toBe(ru('duplicateName'));
        expect(id.nextElementSibling?.textContent).toBe(ru('duplicateLabel'));
        expect(button).toHaveProperty('disabled', true);
        fireEvent.change(id, { target: { value: 'fixed' } });
        expect(screen.queryByText(ru('duplicateLabel'))).toBeNull();
        expect(button).toHaveProperty('disabled', true);
        fireEvent.change(name, { target: { value: 'Fixed' } });
        expect(screen.queryByText(ru('duplicateName'))).toBeNull();
        expect(button).toHaveProperty('disabled', false);
    });
});
