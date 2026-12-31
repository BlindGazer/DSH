// @vitest-environment jsdom

import * as core from '@kalex/dsh-core';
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
    it.each(['ready', 'fallback', 'error'] as const)(
        'reports exactly one %s result when a click joins a background refresh',
        async status => {
            const publish = vi.spyOn(core, 'publishNotification');
            const { api, controller } = makeController();
            const home = { ...account('home'), displayName: 'Home $& {name}' };
            const before = { ...snapshot, accounts: [home] };
            vi.mocked(api.snapshot).mockResolvedValue(before);
            const flight = Promise.withResolvers<OpenAICodexSnapshot>();
            vi.mocked(api.refreshCatalog).mockReturnValueOnce(flight.promise).mockResolvedValue(before);
            await controller.load();
            const background = controller.refreshCatalog('home');
            const manual = controller.refreshCatalog('home', 'manual');
            expect(manual).toBe(background);
            expect(publish).not.toHaveBeenCalled();
            flight.resolve({ ...snapshot, accounts: [{ ...home, catalogStatus: status }] });
            await manual;
            expect(api.refreshCatalog).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'home' });
            expect(publish).toHaveBeenCalledOnce();
            const { rerender } = render(createElement(NotificationHost, { locale: 'ru' }));
            const notice = screen.getByRole('complementary');
            expect(notice.dataset.severity).toBe(status === 'ready' ? 'success' : 'error');
            expect(notice.textContent).toContain(
                status === 'ready'
                    ? 'Список моделей для аккаунта Home $& {name} обновлён.'
                    : 'Home $& {name}: не удалось обновить список моделей.'
            );
            rerender(createElement(NotificationHost, { locale: 'en' }));
            expect(notice.textContent).toContain(
                status === 'ready' ? 'Model list for Home $& {name} updated.' : 'Home $& {name}: could not refresh models.'
            );
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            await controller.refreshCatalog('home');
            await controller.load(true);
            expect(publish).toHaveBeenCalledOnce();
            expect(screen.queryByRole('complementary')).toBeNull();
        }
    );
    it.each(['ready', 'fallback', 'error'] as const)(
        'combines sign-in and its first %s catalog response even with a manual join',
        async status => {
            const publish = vi.spyOn(core, 'publishNotification');
            const { api, controller } = makeController();
            const signedIn = { ...snapshot, accounts: [{ ...account('work', 'fallback'), displayName: 'Office' }] };
            const flight = Promise.withResolvers<OpenAICodexSnapshot>();
            vi.mocked(api.startLogin).mockResolvedValue(signedIn);
            vi.mocked(api.refreshCatalog).mockReturnValueOnce(flight.promise);
            const login = controller.startLogin('work', 'device-code');
            await vi.waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledOnce());
            const manual = controller.refreshCatalog('work', 'manual');
            expect(publish).not.toHaveBeenCalled();
            flight.resolve({ ...snapshot, accounts: [{ ...account('work', status), displayName: 'Office' }] });
            await Promise.all([manual, login]);
            expect(api.refreshCatalog).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', afterLogin: true });
            expect(publish).toHaveBeenCalledOnce();
            render(createElement(NotificationHost, { locale: 'en' }));
            const notice = screen.getByRole('complementary');
            expect(notice.dataset.severity).toBe(status === 'ready' ? 'success' : 'error');
            expect(notice.textContent).toContain(
                status === 'ready' ? 'Office: signed in.' : 'Office: signed in, but the model list could not be loaded:'
            );
        }
    );
    it.each(['login', 'manual'] as const)('reports a rejected %s request once without exposing transport details', async source => {
        const publish = vi.spyOn(core, 'publishNotification');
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
        expect(publish).toHaveBeenCalledOnce();
        const key = source === 'login' ? 'loginCatalogRequestFailed' : 'catalogRequestFailed';
        expect(screen.getByRole('alert').textContent).toBe(text(key, { name: 'work' }));
        expect(document.body.textContent).not.toContain('internal diagnostic');
        rerender(createElement(NotificationHost, { locale: 'ru' }));
        expect(screen.getByRole('alert').textContent).toBe(translateOpenAICodex('ru', key, { name: 'work' }));
        expect(api.refreshCatalog).toHaveBeenCalledOnce();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Закрыть уведомление' }));
        });
        expect(screen.queryByRole('complementary')).toBeNull();
    });
    it.each(['poll', 'callback', 'retry'] as const)('consumes a completed first catalog failure only once via %s', async path => {
        const publish = vi.spyOn(core, 'publishNotification');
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
        expect(screen.getByRole('alert').textContent).toBe('work: signed in, but the model list could not be loaded: service unavailable.');
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            await controller.load(true);
        });
        expect(api.refreshCatalog).not.toHaveBeenCalled();
        expect(publish).toHaveBeenCalledOnce();
        expect(screen.queryByRole('complementary')).toBeNull();
        expect(controller.getSnapshot().snapshot).toEqual(failed);
    });
    it('reports only the sign-in outcome when a manual catalog response also completes sign-in', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const { api, controller } = makeController();
        const work = { ...account('work', 'error'), displayName: 'Office' };
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, status: 'waiting' });
        vi.mocked(api.refreshCatalog).mockResolvedValue({ ...snapshot, accounts: [work] });
        await controller.startLogin('work', 'device-code');
        await controller.refreshCatalog('work', 'manual');
        expect(publish).toHaveBeenCalledOnce();
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByRole('alert').textContent).toBe(text('loginCatalogFailed', { name: 'Office' }));
    });
    it('never assigns a cancelled catalog response to a new attempt with the same label', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const { api, controller } = makeController();
        const work = { ...account('work', 'fallback'), displayName: 'Office' };
        const first = Promise.withResolvers<OpenAICodexSnapshot>();
        const second = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, accounts: [work] });
        vi.mocked(api.refreshCatalog).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const old = controller.startLogin('work', 'device-code');
        await vi.waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledOnce());
        await controller.cancelLogin();
        const current = controller.startLogin('work', 'device-code');
        await vi.waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledTimes(2));
        first.resolve({ ...snapshot, accounts: [account('work', 'error')] });
        await old;
        expect(publish).not.toHaveBeenCalled();
        second.resolve({ ...snapshot, accounts: [{ ...work, catalogStatus: 'ready' }] });
        await current;
        expect(publish).toHaveBeenCalledOnce();
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByText('Office: signed in.')).toBeTruthy();
    });
    it.each(['manual', 'login'] as const)('detaches the pending %s catalog when the same ID changes owner', async source => {
        const publish = vi.spyOn(core, 'publishNotification');
        const { api, controller } = makeController();
        const home = { ...account('shared', 'fallback'), displayName: 'Home', resetScope: 'first' };
        const work = { ...account('shared'), displayName: 'Work', resetScope: 'second' };
        const first = Promise.withResolvers<OpenAICodexSnapshot>();
        const second = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.refreshCatalog).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [home] });
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, accounts: [home] });
        await controller.load();
        const old = source === 'login' ? controller.startLogin('shared', 'device-code', true) : controller.refreshCatalog('shared', source);
        await vi.waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledOnce());
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [work] });
        await controller.load(true);
        const fresh = controller.refreshCatalog('shared', 'manual');
        expect(api.refreshCatalog).toHaveBeenCalledTimes(2);
        first.resolve({ ...snapshot, accounts: [home] });
        await old;
        expect(publish).not.toHaveBeenCalled();
        second.resolve({ ...snapshot, accounts: [work] });
        await fresh;
        expect(publish).toHaveBeenCalledOnce();
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByText('Model list for Work updated.')).toBeTruthy();
    });

    it('keeps the first Home result and its joined request while Work signs in', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const { api, controller } = makeController();
        const home = { ...account('home', 'fallback'), displayName: 'Home' };
        const pending = Promise.withResolvers<OpenAICodexSnapshot>();
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, status: 'waiting' });
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [home] });
        vi.mocked(api.refreshCatalog).mockReturnValue(pending.promise);
        await controller.startLogin('home', 'device-code');
        const poll = controller.load(true);
        await vi.waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledOnce());
        await controller.startLogin('work', 'device-code');
        const joined = controller.refreshCatalog('home', 'manual');
        const failed = { ...home, catalogStatus: 'error' as const };
        const work = { ...account('work'), displayName: 'Work' };
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [failed, work] });
        pending.resolve({ ...snapshot, status: 'waiting', accounts: [failed] });
        await Promise.all([poll, joined]);
        await controller.load(true);
        expect(api.refreshCatalog).toHaveBeenCalledOnce();
        expect(publish).toHaveBeenCalledTimes(2);
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByRole('alert').textContent).toBe(text('loginCatalogFailed', { name: 'Home' }));
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
        expect(screen.getByText('Work: signed in.')).toBeTruthy();
    });

    it('joins the first request during polling without repeating it after dismissal', async () => {
        const { api, controller } = makeController();
        vi.mocked(api.startLogin).mockResolvedValue({ ...snapshot, status: 'waiting' });
        vi.mocked(api.snapshot).mockResolvedValue({ ...snapshot, accounts: [account('work', 'fallback')] });
        vi.mocked(api.refreshCatalog).mockResolvedValue({ ...snapshot, accounts: [account('work', 'error')] });
        await controller.startLogin('work', 'device-code');
        await controller.load(true);
        render(createElement(NotificationHost, { locale: 'en' }));
        expect(screen.getByRole('alert').textContent).toBe(text('loginCatalogFailed', { name: 'work' }));
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            await controller.load(true);
        });
        expect(api.refreshCatalog).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', afterLogin: true });
        expect(screen.queryByRole('complementary')).toBeNull();
    });
    it('merges a manual refresh with a background request and keeps simultaneous failures separate', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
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
        expect(publish).toHaveBeenCalledTimes(2);
        render(createElement(NotificationHost, { locale: 'en' }));
        for (const label of ['work', 'home']) {
            expect(screen.getByRole('alert').textContent).toBe(text('catalogResponseFailed', { name: label }));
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
