// @vitest-environment jsdom

import { NotificationHost } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenAICodexRemote } from '../src/client/features/settings/openAICodexRuntime.ts';
import { OpenAICodexController } from '../src/client/features/settings/openAICodexRuntime.ts';
import { retainQuotaPolling } from '../src/client/features/settings/quotaPolling.ts';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { type AccountSnapshot, CatalogRequestSchema, type OpenAICodexSnapshot } from '../src/shared/remote.ts';
import { isolateHubDocument } from './isolateHubDocument.ts';

beforeEach(isolateHubDocument);

const snapshot: OpenAICodexSnapshot = { accounts: [], status: 'done', deviceCode: '', verificationUri: '', error: '' };
function makeController() {
    const api: OpenAICodexRemote = {
        snapshot: vi.fn(async () => snapshot),
        startLogin: vi.fn(async () => snapshot),
        cancelLogin: vi.fn(async () => snapshot),
        retryLogin: vi.fn(async () => snapshot),
        submitCallbackUrl: vi.fn(async () => snapshot),
        updateAccount: vi.fn(async () => snapshot),
        deleteAccount: vi.fn(async () => snapshot),
        refreshCatalog: vi.fn(async () => snapshot),
        refreshUsage: vi.fn(async () => snapshot),
        saveModels: vi.fn(async () => snapshot),
        consumeReset: vi.fn(async () => snapshot),
        reportUiError: vi.fn(async () => true as const),
        reportUiReady: vi.fn(async () => true as const)
    };
    return { api, controller: new OpenAICodexController(api) };
}
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});
describe('OpenAI Hub quota polling scheduler', () => {
    it('deduplicates multiple UI owners and refreshes at the fastest requested interval', async () => {
        vi.useFakeTimers();
        const { api, controller } = makeController();
        const releaseCard = retainQuotaPolling(controller, 'primary', 300_000);
        const releaseDock = retainQuotaPolling(controller, 'primary', 60_000);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(api.refreshUsage).toHaveBeenCalledTimes(1);
        releaseDock();
        releaseCard();
        expect(vi.getTimerCount()).toBe(0);
    });
    it('pauses hidden polling and performs one refresh when the page becomes visible', async () => {
        vi.useFakeTimers();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        const { api, controller } = makeController();
        const release = retainQuotaPolling(controller, 'primary', 300_000);
        await vi.advanceTimersByTimeAsync(600_000);
        expect(api.refreshUsage).not.toHaveBeenCalled();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => expect(api.refreshUsage).toHaveBeenCalledOnce());
        release();
    });
});

function account(accountLabel: string, catalogStatus: AccountSnapshot['catalogStatus'] = 'ready'): AccountSnapshot {
    return {
        accountLabel,
        authMethod: 'device-code',
        autoRefreshLimits: false,
        models: [{ id: 'model', name: 'Model', enabled: true }],
        catalogStatus,
        catalogError: catalogStatus === 'error' ? 'internal diagnostic' : '',
        loggedIn: true,
        expiresAt: 0,
        usageStatus: 'ready',
        usageLimited: false,
        usageLimits: [],
        usageCredits: '12',
        usageCreditsUnlimited: false,
        resetCards: [],
        resetCardsStatus: 'idle',
        usageUpdatedAt: 0,
        usageError: ''
    };
}
const text = translateOpenAICodex.bind(undefined, 'en');

describe('OpenAI Hub catalog notifications', () => {
    it.each(['login', 'manual'] as const)('reports a rejected %s request once without exposing transport details', async source => {
        const { api, controller } = makeController();
        const signedIn = { ...snapshot, accounts: [account('work', 'fallback')] };
        vi.mocked(api.snapshot).mockResolvedValue(signedIn);
        vi.mocked(api.startLogin).mockResolvedValue(signedIn);
        vi.mocked(api.refreshCatalog).mockRejectedValue(new Error('internal diagnostic'));
        await controller.load();
        if (source === 'login') await expect(controller.startLogin('work', 'device-code')).resolves.toEqual(signedIn);
        else await expect(controller.refreshCatalog('work', 'manual')).rejects.toThrow('OpenAI Hub request failed');

        const input = { accountLabel: 'work', ...(source === 'login' ? { afterLogin: true } : {}) };
        expect(api.refreshCatalog).toHaveBeenCalledExactlyOnceWith(CatalogRequestSchema.parse(input));
        const { rerender } = render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByText(`work: ${text('catalogError')}`)).toBeTruthy();
        expect(screen.getByText(text('catalogRequestFailed'))).toBeTruthy();
        expect(screen.queryByText('internal diagnostic')).toBeNull();
        const ru = translateOpenAICodex.bind(undefined, 'ru');
        rerender(createElement(NotificationHost, { locale: 'ru' }));
        expect(screen.getByText(`work: ${ru('catalogError')}`)).toBeTruthy();
        expect(screen.getByText(ru('catalogRequestFailed'))).toBeTruthy();
        expect(api.refreshCatalog).toHaveBeenCalledOnce();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Закрыть уведомление' }));
        });
        expect(screen.queryByRole('complementary')).toBeNull();
    });
    it.each(['poll', 'callback', 'retry'] as const)('consumes a completed first catalog failure only once via %s', async path => {
        const { api, controller } = makeController();
        const failed = { ...snapshot, accounts: [account('other', 'error'), account('work', 'error')] };
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, status: 'waiting' });
        vi.mocked(api.snapshot).mockResolvedValue(failed);
        vi.mocked(api.submitCallbackUrl).mockResolvedValue(failed);
        vi.mocked(api.retryLogin).mockResolvedValue(failed);
        await controller.startLogin('work', 'browser-oauth', true);
        if (path === 'callback') await controller.submitCallbackUrl('synthetic');
        else if (path === 'retry') await controller.retryLogin();
        else await controller.load(true);
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByText(`work: ${text('catalogError')}`)).toBeTruthy();
        expect(screen.getByText(text('catalogResponseFailed'))).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            await controller.load(true);
        });
        expect(api.refreshCatalog).not.toHaveBeenCalled();
        expect(screen.queryByRole('complementary')).toBeNull();
        expect(controller.getSnapshot().snapshot).toEqual(failed);
    });
    it('joins the first request during polling without repeating it after dismissal', async () => {
        const { api, controller } = makeController();
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, status: 'waiting' });
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [account('work', 'fallback')] });
        vi.mocked(api.refreshCatalog).mockResolvedValue({ ...snapshot, accounts: [account('work', 'error')] });
        await controller.startLogin('work', 'device-code');
        await controller.load(true);
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByText(`work: ${text('catalogError')}`)).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            await controller.load(true);
        });
        expect(api.refreshCatalog).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', afterLogin: true });
        expect(screen.queryByRole('complementary')).toBeNull();
    });
    it('merges a manual refresh with a background request and keeps simultaneous failures separate', async () => {
        const { api, controller } = makeController();
        const failed = { ...snapshot, accounts: [account('work', 'error'), account('home', 'error')] };
        vi.mocked(api.snapshot).mockResolvedValue(failed);
        const first = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.refreshCatalog).mockReturnValueOnce(first.promise).mockResolvedValue(failed);
        await controller.load();
        const background = controller.refreshCatalog('home');
        const manual = controller.refreshCatalog('home', 'manual');
        await controller.refreshCatalog('work', 'manual');
        first.resolve(failed);
        await Promise.all([background, manual]);
        expect(api.refreshCatalog).toHaveBeenCalledTimes(2);
        render(createElement(NotificationHost, { locale: 'en' }));
        for (const label of ['work', 'home']) {
            expect(screen.getByText(`${label}: ${text('catalogError')}`)).toBeTruthy();
            expect(screen.getByText(text('catalogResponseFailed'))).toBeTruthy();
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            });
        }
        expect(screen.queryByRole('complementary')).toBeNull();
    });
    it('keeps diagnostic data without replaying failed background requests when opening the panel', async () => {
        vi.useFakeTimers();
        const { api, controller } = makeController();
        const work = account('work', 'error');
        const enabled = { ...work, autoRefreshLimits: true, usageStatus: 'error' as const, usageError: 'usage diagnostic' };
        const failed = { ...snapshot, accounts: [enabled] };
        vi.mocked(api.snapshot)
            .mockResolvedValueOnce({ ...snapshot, accounts: [work] })
            .mockResolvedValue(failed);
        vi.mocked(api.updateAccount).mockResolvedValue(failed);
        vi.mocked(api.refreshUsage).mockRejectedValueOnce(new Error('network')).mockResolvedValue(failed);
        vi.mocked(api.refreshCatalog).mockResolvedValue(failed);
        await controller.load(true);
        await controller.updateAccount('work', 'work', true);
        const stop = retainQuotaPolling(controller, 'work', 300_000, true);
        try {
            await vi.advanceTimersByTimeAsync(0);
            expect(api.refreshUsage).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(300_000);
            expect(api.refreshUsage).toHaveBeenCalledTimes(2);
            document.dispatchEvent(new Event('visibilitychange'));
            await vi.advanceTimersByTimeAsync(0);
            expect(api.refreshUsage).toHaveBeenCalledTimes(3);
            await controller.refreshCatalog('work');
            await controller.load(true);
            expect(controller.getSnapshot().snapshot).toEqual(failed);
            render(createElement(NotificationHost, { locale: 'en' }));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(0);
            });
            expect(screen.queryByRole('complementary')).toBeNull();
        } finally {
            stop();
        }
    });
});
