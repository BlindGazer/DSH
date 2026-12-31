// @vitest-environment jsdom
import { NotificationHost } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CodexModelsFooterEntry } from '../src/client/features/settings/CodexModelsFooterEntry.tsx';
import { CodexQuotaDock } from '../src/client/features/settings/CodexQuotaDock.tsx';
import { usageRefreshInterval } from '../src/client/features/settings/hooks/useCodexAccountPolling.ts';
import type { ModelDirectories, ModelSelectionState } from '../src/client/features/settings/modelSelectionSource.ts';
import { OpenAICodexController } from '../src/client/features/settings/openAICodexRuntime.ts';
import { disposeQuotaPolling, retainQuotaPolling } from '../src/client/features/settings/quotaPolling.ts';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { AccountSnapshotSchema, type OpenAIHubRemote, SnapshotSchema } from '../src/shared/remote.ts';
import { isolateHubDocument } from './isolateHubDocument.ts';

beforeEach(isolateHubDocument);

const text = (key: Parameters<typeof translateOpenAICodex>[1]) => translateOpenAICodex('en', key);
function account(label: string, usedPercent = 90) {
    return AccountSnapshotSchema.parse({
        accountLabel: label,
        authMethod: 'device-code',
        autoRefreshLimits: false,
        models: [{ id: 'gpt-6.2-sol', name: 'Sol', enabled: true }],
        catalogStatus: 'ready',
        catalogError: '',
        loggedIn: true,
        expiresAt: Date.now() + 1000000,
        usageStatus: 'ready',
        usageLimited: false,
        usageLimits: [{ name: 'Codex', usedPercent, windowSeconds: 3600, resetAt: Date.now() + 100000 }],
        usageCredits: '',
        usageCreditsUnlimited: false,
        resetCards: [],
        resetCardsStatus: 'ready',
        usageUpdatedAt: Date.now(),
        usageError: ''
    });
}
function harness(accounts = [account('work'), account('personal', 10)]) {
    const snapshot = SnapshotSchema.parse({ accounts, status: 'idle', deviceCode: '', verificationUri: '', error: '' });
    const reply = async () => snapshot;
    const remote = {
        snapshot: vi.fn(reply),
        startLogin: reply,
        cancelLogin: reply,
        retryLogin: reply,
        submitCallbackUrl: reply,
        updateAccount: vi.fn(reply),
        deleteAccount: reply,
        refreshCatalog: reply,
        refreshUsage: vi.fn<OpenAIHubRemote['refreshUsage']>(reply),
        saveModels: reply,
        consumeReset: reply,
        reportUiError: async () => true as const,
        reportUiReady: async () => true as const
    };
    const controller = new OpenAICodexController(remote);
    let current: ModelSelectionState = { current: { provider: 'openai-hub', model: 'work/gpt-6.2-sol' }, routable: true };
    const listeners = new Set<() => void>();
    const source = {
        store: {
            getSnapshot: () => current,
            subscribe: (listener: () => void) => {
                listeners.add(listener);
                return () => listeners.delete(listener);
            }
        },
        load: async () => current
    };
    const directories: ModelDirectories = { directoryFor: () => source };
    return {
        controller,
        remote,
        directories,
        listeners,
        source,
        snapshot,
        dock: (sessionId: string) => (
            <CodexQuotaDock controller={controller} directories={directories} sessionId={sessionId} locale="en" text={text} />
        ),
        select: (value: ModelSelectionState) => {
            current = value;
            for (const listener of listeners) listener();
        }
    };
}
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});
describe('selected OpenAI Hub account', () => {
    it('does not poll enabled accounts without a dialog or a matching chat, even with no windows', async () => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true, usageLimits: [] }]);
        await h.controller.load();
        const added = vi.spyOn(document, 'addEventListener');
        await act(async () => {
            render(<CodexModelsFooterEntry controller={h.controller} locale="en" text={text} />);
        });
        expect(screen.getByTestId('openai-hub-models-footer-work')).toBeTruthy();
        expect(added.mock.calls.filter(([event]) => event === 'visibilitychange')).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(600_000);
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each(['list', 'chat first', 'list first', 'hidden'])(
        'requests missing windows only once from the switch with credits: %s',
        async mode => {
            vi.useFakeTimers();
            const work = { ...account('work'), usageLimits: [], usageCredits: '12' };
            const h = harness([work]);
            const enabled = { ...h.snapshot, accounts: [{ ...work, autoRefreshLimits: true }] };
            h.remote.updateAccount.mockResolvedValueOnce(enabled);
            h.remote.refreshUsage.mockResolvedValueOnce(enabled);
            const view = await act(async () =>
                render(
                    <>
                        {mode === 'chat first' && h.dock('one')}
                        <CodexModelsFooterEntry controller={h.controller} locale="en" text={text} />
                        {mode === 'list first' && h.dock('one')}
                    </>
                )
            );
            const toggle = view.container.querySelector('button[data-checked]');
            if (!toggle) throw new Error('Missing switch');
            expect(h.remote.refreshUsage).not.toHaveBeenCalled();
            if (mode === 'hidden') Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
            await act(async () => {
                fireEvent.click(toggle);
            });
            expect(toggle.getAttribute('data-checked')).toBe('true');
            if (mode === 'hidden') expect(h.remote.refreshUsage).not.toHaveBeenCalled();
            else
                expect(h.remote.refreshUsage).toHaveBeenCalledExactlyOnceWith(
                    { accountLabel: 'work', automatic: true },
                    expect.any(AbortSignal)
                );
            if (mode === 'list') {
                await vi.advanceTimersByTimeAsync(600_000);
                expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
                expect(vi.getTimerCount()).toBe(0);
            }
        }
    );
    it.each(['transport', 'validation'])(
        'does not request missing limits on a remote enable after a rejected local toggle: %s',
        async failure => {
            const work = { ...account('work'), usageLimits: [], usageCredits: '12' };
            const h = harness([work]);
            if (failure === 'transport') h.remote.updateAccount.mockRejectedValueOnce(new Error('Save failed'));
            else h.remote.updateAccount.mockResolvedValueOnce({ ...h.snapshot, accountErrors: { accountLabel: 'duplicateLabel' } });
            render(<NotificationHost locale="en" />);
            render(<CodexModelsFooterEntry controller={h.controller} locale="en" text={text} />);
            const row = await screen.findByTestId('openai-hub-models-footer-work');
            const toggle = row.querySelector('button[data-checked]');
            if (!toggle) throw new Error('Missing switch');
            await act(async () => {
                fireEvent.click(toggle);
            });
            const message = translateOpenAICodex('en', 'autoRefreshFailed', { name: 'work' });
            expect(within(row).queryByText(message)).toBeNull();
            expect(screen.getByRole('alert').textContent).toBe(message);
            expect(toggle.getAttribute('data-checked')).toBe('false');
            const enabled = { ...h.snapshot, accounts: [{ ...work, autoRefreshLimits: true }] };
            h.remote.snapshot.mockResolvedValueOnce(enabled);
            h.remote.refreshUsage.mockResolvedValueOnce(enabled);
            await act(async () => {
                await h.controller.load(true);
            });
            expect(toggle.getAttribute('data-checked')).toBe('true');
            expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        }
    );
    it('cancels an unfinished one-time request on disable', async () => {
        const work = { ...account('work'), usageLimits: [] };
        const h = harness([work]);
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.updateAccount.mockResolvedValueOnce({ ...h.snapshot, accounts: [{ ...work, autoRefreshLimits: true }] });
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        const view = render(<CodexModelsFooterEntry controller={h.controller} locale="en" text={text} />);
        await screen.findByTestId('openai-hub-models-footer-work');
        const toggle = view.container.querySelector('button[data-checked]');
        if (!toggle) throw new Error('Missing switch');
        await act(async () => {
            fireEvent.click(toggle);
        });
        expect(h.remote.refreshUsage.mock.calls[0]?.[1]?.aborted).toBe(false);
        await act(async () => {
            fireEvent.click(toggle);
        });
        expect(h.remote.refreshUsage.mock.calls[0]?.[1]?.aborted).toBe(true);
        pending.resolve(h.snapshot);
    });
    it('shares a pending request between the dialog and chat and cancels it only on last close', async () => {
        vi.useFakeTimers();
        const h = harness([
            { ...account('work'), autoRefreshLimits: true },
            { ...account('personal'), autoRefreshLimits: true }
        ]);
        const added = vi.spyOn(document, 'addEventListener');
        const removed = vi.spyOn(document, 'removeEventListener');
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        await act(async () => {
            render(<CodexModelsFooterEntry controller={h.controller} locale="en" text={text} />);
        });
        const row = within(screen.getByTestId('openai-hub-models-footer-work'));
        expect(row.getByText('10%')).toBeTruthy();
        expect(row.queryByText('No data')).toBeNull();
        const gear = row.getByTestId('dsh-button');
        fireEvent.click(gear);
        expect(screen.getByTestId('openai-hub-account-work')).toBeTruthy();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(299_999);
        });
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1);
        });
        const signal = h.remote.refreshUsage.mock.calls[0]?.[1];
        expect(signal?.aborted).toBe(false);
        const chat = render(
            <CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="one" locale="en" text={text} />
        );
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300_000);
        });
        fireEvent.keyDown(screen.getByTestId('dsh-modal-card'), { key: 'Escape' });
        expect(screen.queryByTestId('openai-hub-account-work')).toBeNull();
        expect(signal?.aborted).toBe(false);
        expect(h.remote.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, signal);
        chat.unmount();
        expect(signal?.aborted).toBe(true);
        expect(h.listeners.size).toBe(0);
        const subscriptions = added.mock.calls.filter(([event]) => event === 'visibilitychange');
        expect(subscriptions).toHaveLength(1);
        expect(removed).toHaveBeenCalledWith('visibilitychange', subscriptions[0]?.[1]);
        const before = h.controller.getSnapshot();
        h.remote.snapshot.mockClear();
        pending.resolve({ ...h.snapshot, accounts: [] });
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(600_000);
        expect(h.controller.getSnapshot()).toBe(before);
        expect(h.remote.snapshot).not.toHaveBeenCalled();
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });
    it('switches directory subscriptions and stops the old route on null, unroutable and stale selections', async () => {
        vi.useFakeTimers();
        const h = harness([
            { ...account('work'), autoRefreshLimits: true },
            { ...account('personal', 10), autoRefreshLimits: true }
        ]);
        const other = harness();
        const chosen = { provider: 'openai-hub', model: 'personal/gpt-6.2-sol' };
        other.select({ current: chosen, routable: true });
        const directories = { directoryFor: (id: string) => (id === 'one' ? h.source : other.source) };
        const dock = (sessionId: string) => (
            <CodexQuotaDock controller={h.controller} directories={directories} sessionId={sessionId} locale="en" text={text} />
        );
        const chat = render(dock('one'));
        await act(async () => {
            await h.controller.load();
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });
        expect(h.remote.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
        await act(async () => {
            chat.rerender(dock('two'));
        });
        expect(h.listeners.size).toBe(0);
        expect(other.listeners.size).toBe(1);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300_000);
        });
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(2);
        expect(h.remote.refreshUsage).toHaveBeenLastCalledWith({ accountLabel: 'personal', automatic: true }, expect.any(AbortSignal));
        for (const state of [
            { current: chosen, routable: null },
            { current: chosen, routable: false },
            { current: null, routable: null },
            { current: { ...chosen, model: 'personal/gone' }, routable: true },
            { current: { ...chosen, provider: 'different' }, routable: true }
        ]) {
            await act(async () => {
                other.select(state);
            });
            expect(screen.queryByTestId('openai-hub-quota-dock')).toBeNull();
            await vi.advanceTimersByTimeAsync(300_000);
            expect(h.remote.refreshUsage).toHaveBeenCalledTimes(2);
        }
        chat.unmount();
        expect(other.listeners.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each(['added', 'enabled'])('recognizes a remotely %s account or model without opening settings', async change => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true };
        const other = { ...account('personal'), autoRefreshLimits: true };
        const h = harness([work, other]);
        const disabled = { ...work, models: work.models.map(model => ({ ...model, enabled: false })) };
        h.remote.snapshot.mockResolvedValueOnce({ ...h.snapshot, accounts: change === 'added' ? [other] : [disabled, other] });
        await h.controller.load();
        if (change === 'enabled') h.select({ current: { provider: 'other', model: 'some' }, routable: true });
        const chat = render(h.dock('one'));
        if (change === 'enabled') expect(h.remote.snapshot).toHaveBeenCalledOnce();
        await act(async () => h.select({ current: { provider: 'openai-hub', model: 'work/gpt-6.2-sol' }, routable: true }));
        expect(screen.getByRole('button', { name: '10%' })).toBeTruthy();
        expect(h.remote.snapshot).toHaveBeenCalledTimes(2);
        await act(() => vi.advanceTimersByTimeAsync(60_000));
        expect(h.remote.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
        chat.unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each([false, null])('reconciles once with routable=%s but waits for directory confirmation', async routable => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true, usageLimits: [] }]);
        h.remote.snapshot.mockResolvedValueOnce({ ...h.snapshot, accounts: [] });
        await h.controller.load();
        const current = { provider: 'openai-hub', model: 'work/gpt-6.2-sol' };
        h.select({ current, routable });
        const load = vi.spyOn(h.source, 'load');
        await act(async () => {
            render(h.dock('one'));
        });
        expect(load).toHaveBeenCalledOnce();
        expect(h.remote.snapshot).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(600_000);
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
        await act(async () => h.select({ current, routable: true }));
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        expect(h.remote.snapshot).toHaveBeenCalledTimes(2);
    });
    it.each(['disabled', 'deleted'])('stops the same route in another session after auto-refresh is %s', async change => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true };
        const h = harness([work]);
        const poll = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(poll.promise);
        const chat = await act(async () => render(h.dock('one')));
        await act(() => vi.advanceTimersByTimeAsync(60_000));
        const signal = h.remote.refreshUsage.mock.calls[0]?.[1];
        expect(signal?.aborted).toBe(false);
        const accounts = change === 'deleted' ? [] : [{ ...work, autoRefreshLimits: false }];
        h.remote.snapshot.mockResolvedValueOnce({ ...h.snapshot, accounts });
        await act(async () => chat.rerender(h.dock('two')));
        expect(signal?.aborted).toBe(true);
        await act(async () => poll.resolve(h.snapshot));
        await vi.advanceTimersByTimeAsync(600_000);
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual(accounts);
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });
    it('does not start another poll for the same route during a delayed session check', async () => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true }]);
        const chat = await act(async () => render(h.dock('one')));
        const fresh = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(fresh.promise);
        await act(async () => chat.rerender(h.dock('two')));
        await act(() => vi.advanceTimersByTimeAsync(60_000));
        await act(async () => fresh.resolve({ ...h.snapshot, accounts: [] }));
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each(['failed', 'superseded'])('does not confirm cached auto-refresh after a %s snapshot', async reason => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true, usageLimits: [] }]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(pending.promise);
        const chat = await act(async () => render(h.dock('one')));
        if (reason === 'failed') await act(async () => pending.reject(new Error('offline')));
        else {
            const change = Promise.withResolvers<typeof h.snapshot>();
            h.remote.updateAccount.mockReturnValueOnce(change.promise);
            const update = h.controller.updateAccount('work', 'work', false);
            await act(async () => pending.resolve(h.snapshot));
            expect(h.remote.refreshUsage).not.toHaveBeenCalled();
            await act(async () => {
                change.resolve({ ...h.snapshot, accounts: [account('work')] });
                await update;
            });
        }
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        await act(async () => chat.rerender(h.dock('two')));
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
    });
    it('does not confirm a snapshot taken during a previous save until reconciliation', async () => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true, usageLimits: [] };
        const h = harness([work]);
        await h.controller.load();
        const change = Promise.withResolvers<typeof h.snapshot>();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        const final = Promise.withResolvers<typeof h.snapshot>();
        h.remote.updateAccount.mockReturnValueOnce(change.promise);
        h.remote.snapshot.mockReturnValueOnce(pending.promise).mockReturnValueOnce(final.promise);
        const update = h.controller.updateAccount('work', 'work', false);
        await act(async () => render(h.dock('one')));
        const disabled = { ...h.snapshot, accounts: [{ ...work, autoRefreshLimits: false }] };
        await act(async () => {
            change.resolve(disabled);
            await update;
            pending.resolve(h.snapshot);
        });
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        await act(async () => final.resolve(disabled));
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual(disabled.accounts);
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each([true, false])('accepts a saved setting instead of a superseded check (save first: %s)', async saveFirst => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: false, usageLimits: [] };
        const h = harness([work]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(pending.promise);
        await act(async () => render(h.dock('one')));
        const change = Promise.withResolvers<typeof h.snapshot>();
        h.remote.updateAccount.mockReturnValueOnce(change.promise);
        const update = h.controller.updateAccount('work', 'work', true);
        if (!saveFirst) await act(async () => pending.resolve(h.snapshot));
        const enabled = { ...h.snapshot, accounts: [{ ...work, autoRefreshLimits: true }] };
        h.remote.refreshUsage.mockResolvedValueOnce(enabled);
        await act(async () => {
            change.resolve(enabled);
            await update;
        });
        if (saveFirst) await act(async () => pending.resolve(h.snapshot));
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(1);
    });
    it.each([true, false])('refreshes known limits when a chat check spans a hidden interval (pending poll: %s)', async polling => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true }]);
        const chat = await act(async () => render(h.dock('one')));
        if (polling) {
            h.remote.refreshUsage.mockReturnValueOnce(Promise.withResolvers<typeof h.snapshot>().promise);
            await act(() => vi.advanceTimersByTimeAsync(60_000));
            expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
            h.remote.refreshUsage.mockClear();
        }
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(pending.promise);
        await act(async () => chat.rerender(h.dock('two')));
        for (const value of ['hidden', 'visible']) {
            Object.defineProperty(document, 'visibilityState', { configurable: true, value });
            await act(async () => document.dispatchEvent(new Event('visibilitychange')));
        }
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        await act(async () => pending.resolve(h.snapshot));
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        expect(h.remote.snapshot).toHaveBeenCalledTimes(2);
    });
    it('does not start an immediate quota request from a stale enabled snapshot', async () => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true, usageLimits: [] }]);
        await h.controller.load();
        const fresh = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(fresh.promise);
        render(h.dock('one'));
        await act(async () => fresh.resolve({ ...h.snapshot, accounts: [] }));
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each([true, false])('does not trust an older snapshot after switching chats (still open: %s)', async open => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true, usageLimits: [] }]);
        const old = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ...h.snapshot, accounts: [] });
        const chat = await act(async () => render(h.dock('one')));
        expect(h.remote.snapshot).toHaveBeenCalledOnce();
        await act(async () => chat.rerender(h.dock('two')));
        if (!open) chat.unmount();
        await act(async () => old.resolve(h.snapshot));
        await vi.advanceTimersByTimeAsync(600_000);
        expect(h.remote.snapshot).toHaveBeenCalledTimes(open ? 2 : 1);
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });
    it('waits for visibility if a previous snapshot finishes in the background', async () => {
        vi.useFakeTimers();
        const h = harness([{ ...account('work'), autoRefreshLimits: true, usageLimits: [] }]);
        const old = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ...h.snapshot, accounts: [] });
        const chat = await act(async () => render(h.dock('one')));
        await act(async () => chat.rerender(h.dock('two')));
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        await act(async () => old.resolve(h.snapshot));
        expect(h.remote.snapshot).toHaveBeenCalledOnce();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        await act(async () => document.dispatchEvent(new Event('visibilitychange')));
        expect(h.remote.snapshot).toHaveBeenCalledTimes(2);
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
    });
    it('defers a hidden chat snapshot until visible and shares a simultaneous footer load', async () => {
        vi.useFakeTimers();
        const h = harness();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        const chat = render(h.dock('one'));
        expect(h.remote.snapshot).not.toHaveBeenCalled();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        await act(async () => document.dispatchEvent(new Event('visibilitychange')));
        expect(h.remote.snapshot).toHaveBeenCalledOnce();
        await act(async () =>
            chat.rerender(
                <>
                    <CodexModelsFooterEntry controller={h.controller} locale="en" text={text} />
                    {h.dock('two')}
                </>
            )
        );
        expect(h.remote.snapshot).toHaveBeenCalledTimes(2);
    });
    it('keeps the same quota request when switching models of one account at the same interval', async () => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true, usageLimits: [] };
        work.models.push({ id: 'other', name: 'Other', enabled: true });
        const h = harness([work]);
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        await act(async () => {
            render(<CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="one" locale="en" text={text} />);
        });
        act(() => h.select({ current: { provider: 'openai-hub', model: 'work/other' }, routable: true }));
        expect(h.remote.refreshUsage.mock.calls[0]?.[1]?.aborted).toBe(false);
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        await act(async () => pending.resolve(h.snapshot));
    });
    it.each(['disabled', 'deleted', 'restored'])('resolves conflicting poll and snapshot results when an account was %s', async change => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true, usageLimits: [] };
        const h = harness([work]);
        const poll = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(poll.promise);
        const chat = await act(async () => render(h.dock('one')));
        const delayed = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(delayed.promise);
        await act(async () => chat.rerender(h.dock('two')));
        const accounts = change === 'deleted' ? [] : [{ ...work, autoRefreshLimits: false }];
        await act(async () => poll.resolve({ ...h.snapshot, accounts }));
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual(accounts);
        const actual = change === 'restored' ? h.snapshot : { ...h.snapshot, accounts };
        h.remote.snapshot.mockResolvedValueOnce(actual);
        await act(async () => delayed.resolve(h.snapshot));
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual(actual.accounts);
        expect(h.remote.snapshot).toHaveBeenCalledTimes(3);
        await act(() => vi.advanceTimersByTimeAsync(60_000));
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(change === 'restored' ? 2 : 1);
    });
    it('keeps newer quota data when a delayed chat snapshot disables polling', async () => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true, usageLimits: [] };
        const h = harness([work]);
        const poll = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(poll.promise);
        const chat = await act(async () => render(h.dock('one')));
        const delayed = Promise.withResolvers<typeof h.snapshot>();
        h.remote.snapshot.mockReturnValueOnce(delayed.promise);
        await act(async () => chat.rerender(h.dock('two')));
        const updated = { ...work, usageUpdatedAt: work.usageUpdatedAt + 1, usageLimits: account('work', 25).usageLimits };
        await act(async () => poll.resolve({ ...h.snapshot, accounts: [updated] }));
        expect(screen.getByRole('button', { name: '75%' })).toBeTruthy();
        await act(async () => delayed.resolve({ ...h.snapshot, accounts: [{ ...work, autoRefreshLimits: false }] }));
        expect(screen.getByRole('button', { name: '75%' })).toBeTruthy();
        expect(vi.getTimerCount()).toBe(0);
    });
    it('keeps a pending account request when a different model changes the polling interval', async () => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true };
        work.models.push({ id: 'other', name: 'Other', enabled: true });
        const hourly = { windowSeconds: 3600, resetAt: Date.now() + 3_600_000 };
        work.usageLimits = [
            { ...hourly, name: 'gpt-6.2-sol', usedPercent: 90 },
            { ...hourly, name: 'other', usedPercent: 10 }
        ];
        const h = harness([work]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        await act(async () => render(h.dock('one')));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });
        const signal = h.remote.refreshUsage.mock.calls[0]?.[1];
        act(() => h.select({ current: { provider: 'openai-hub', model: 'work/other' }, routable: true }));
        expect(signal?.aborted).toBe(false);
        await act(async () => pending.resolve({ ...h.snapshot, accounts: [{ ...work, usageCredits: 'fresh' }] }));
        expect(h.controller.getSnapshot().snapshot?.accounts[0]?.usageCredits).toBe('fresh');
        await vi.advanceTimersByTimeAsync(299_999);
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1);
        });
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(2);
    });
    it.each(['logout', 'disabled', 'removed'])('stops chat polling when the host reports %s', async reason => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true };
        const personal = account('personal');
        const h = harness([work, personal]);
        await h.controller.load();
        const updated = { ...work, loggedIn: reason !== 'logout', autoRefreshLimits: reason !== 'disabled', expiresAt: 0 };
        const accounts = reason === 'removed' ? [personal] : [updated, personal];
        h.remote.refreshUsage.mockResolvedValueOnce({ ...h.snapshot, accounts });
        await act(async () => render(h.dock('one')));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual(accounts);
        await vi.advanceTimersByTimeAsync(600_000);
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each(['reauthentication', 'reset'])('ignores an older poll after %s of the same account', async change => {
        const work = { ...account('work'), autoRefreshLimits: true };
        const h = harness([work]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        const poll = h.controller.pollUsage('work', new AbortController().signal);
        const renewed = change === 'reset' ? { ...work, usageResetCredits: 1 } : { ...work, expiresAt: work.expiresAt + 3600000 };
        h.remote.snapshot.mockResolvedValueOnce({ ...h.snapshot, accounts: [renewed] });
        await h.controller.load(true);
        pending.resolve({ ...h.snapshot, accounts: [{ ...work, usageCredits: 'old' }] });
        await poll;
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual([renewed]);
    });
    it.each([true, false])('keeps cards with their account when a poll finishes before the new snapshot: %s', async pollFirst => {
        const work = { ...account('work'), autoRefreshLimits: true, resetScope: crypto.randomUUID() };
        const replacement = { ...work, resetScope: crypto.randomUUID(), resetCards: [{ id: 'replacement' }] };
        const h = harness([work]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        const reading = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        h.remote.snapshot.mockReturnValueOnce(reading.promise);
        const poll = h.controller.pollUsage('work', new AbortController().signal);
        const load = h.controller.load(true);
        const finishPoll = async () => {
            pending.resolve({ ...h.snapshot, accounts: [{ ...work, resetCards: [{ id: 'old' }] }] });
            await poll;
        };
        if (pollFirst) await finishPoll();
        reading.resolve({ ...h.snapshot, accounts: [replacement] });
        await load;
        if (!pollFirst) await finishPoll();
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual([replacement]);
    });
    it('accepts current quota data when the rotated expiry was already published', async () => {
        const work = { ...account('work'), autoRefreshLimits: true };
        const h = harness([work]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        const poll = h.controller.pollUsage('work', new AbortController().signal);
        const renewed = { ...work, expiresAt: work.expiresAt + 3600000 };
        h.remote.snapshot.mockResolvedValueOnce({ ...h.snapshot, accounts: [renewed] });
        await h.controller.load(true);
        pending.resolve({ ...h.snapshot, accounts: [{ ...renewed, usageCredits: '42' }] });
        await poll;
        expect(h.controller.getSnapshot().snapshot?.accounts[0]?.usageCredits).toBe('42');
    });
    it('keeps a newly added account when a missing result for the old label arrives late', async () => {
        const work = { ...account('work'), autoRefreshLimits: true };
        const h = harness([work]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        const poll = h.controller.pollUsage('work', new AbortController().signal);
        const empty = { ...h.snapshot, accounts: [] };
        h.remote.snapshot.mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...h.snapshot, accounts: [{ ...work }] });
        await h.controller.load(true);
        await h.controller.load(true);
        pending.resolve(empty);
        await poll;
        expect(h.controller.getSnapshot().snapshot?.accounts).toEqual([work]);
    });
    it('merges concurrent quota results without undoing a newer edit on a different account', async () => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true };
        const personal = { ...account('personal'), autoRefreshLimits: true };
        const h = harness([work, personal]);
        await h.controller.load();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        const release = retainQuotaPolling(h.controller, 'work', 60_000);
        try {
            await vi.advanceTimersByTimeAsync(60_000);
            h.remote.updateAccount.mockResolvedValueOnce({ ...h.snapshot, accounts: [work, { ...personal, autoRefreshLimits: false }] });
            await h.controller.updateAccount('personal', 'personal', false);
            pending.resolve({ ...h.snapshot, accounts: [{ ...work, usageCredits: '42' }, personal] });
            await vi.advanceTimersByTimeAsync(0);
            expect(h.controller.getSnapshot().snapshot?.accounts).toEqual([
                { ...work, usageCredits: '42' },
                { ...personal, autoRefreshLimits: false }
            ]);
        } finally {
            release();
        }
    });
    it('aborts only the detached account, then cancels the other on plugin disposal', async () => {
        vi.useFakeTimers();
        const h = harness([
            { ...account('work'), autoRefreshLimits: true },
            { ...account('personal'), autoRefreshLimits: true }
        ]);
        await h.controller.load();
        const requests = [Promise.withResolvers<typeof h.snapshot>(), Promise.withResolvers<typeof h.snapshot>()];
        for (const request of requests) h.remote.refreshUsage.mockReturnValueOnce(request.promise);
        const release = retainQuotaPolling(h.controller, 'work', 60_000);
        const releaseOther = retainQuotaPolling(h.controller, 'personal', 60_000);
        await vi.advanceTimersByTimeAsync(60_000);
        release();
        expect(h.remote.refreshUsage.mock.calls.map(([, signal]) => signal?.aborted)).toEqual([true, false]);
        disposeQuotaPolling(h.controller);
        expect(h.remote.refreshUsage.mock.calls[1]?.[1]?.aborted).toBe(true);
        releaseOther();
        for (const request of requests) request.reject(new Error('closed'));
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(600_000);
        expect(vi.getTimerCount()).toBe(0);
        expect(h.remote.snapshot).toHaveBeenCalledOnce();
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(2);
    });
    it.each([
        { usageCredits: '', usageUpdatedAt: 0 },
        { usageCredits: '10', usageUpdatedAt: 123456789 }
    ])('fetches missing windows immediately on enable with usageUpdatedAt=$usageUpdatedAt and stops on disable', async usage => {
        vi.useFakeTimers();
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        const empty = { ...account('work'), usageStatus: 'idle' as const, usageLimits: [], ...usage };
        const h = harness([empty]);
        await act(async () => {
            render(<CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="one" locale="en" text={text} />);
        });
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
        expect(screen.queryByTestId('openai-hub-quota-dock')).toBeNull();
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.updateAccount.mockResolvedValueOnce({ ...h.snapshot, accounts: [{ ...empty, autoRefreshLimits: true }] });
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        await act(async () => {
            await h.controller.updateAccount('work', 'work', true);
        });
        expect(h.remote.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
        expect(h.controller.getSnapshot().snapshot?.accounts[0]?.autoRefreshLimits).toBe(true);
        await act(async () => {
            await h.controller.updateAccount('work', 'work', false);
        });
        expect(h.remote.refreshUsage.mock.calls[0]?.[1]?.aborted).toBe(true);
        pending.resolve({ ...h.snapshot, accounts: [{ ...account('work'), autoRefreshLimits: true }] });
        await vi.advanceTimersByTimeAsync(300000);
        expect(h.controller.getSnapshot().snapshot?.accounts[0]?.autoRefreshLimits).toBe(false);
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
    });
    it('follows the selected account, shows only its circular status, and hides for other or stale selections', async () => {
        const h = harness();
        render(<CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="session-test" locale="en" text={text} />);
        const status = await screen.findByTestId('openai-hub-quota-dock');
        expect(within(status).getByRole('button', { name: '10%' })).toBeTruthy();
        expect(status.textContent).not.toContain('work');
        expect(status.textContent).not.toContain('personal');
        await act(async () => h.select({ current: { provider: 'openai-hub', model: 'personal/gpt-6.2-sol' }, routable: true }));
        expect(within(status).getByRole('button', { name: '90%' })).toBeTruthy();
        act(() => h.select({ current: { provider: 'other', model: 'work/gpt-6.2-sol' }, routable: true }));
        expect(screen.queryByTestId('openai-hub-quota-dock')).toBeFalsy();
        await act(async () => h.select({ current: { provider: 'openai-hub', model: 'deleted/gpt-6.2-sol' }, routable: false }));
        expect(screen.queryByTestId('openai-hub-quota-dock')).toBeFalsy();
    });
    it('shows the themed quota preview outside the composer on hover without a native title', async () => {
        const h = harness();
        render(<CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="session-test" locale="en" text={text} />);
        const status = await screen.findByTestId('openai-hub-quota-dock');
        const trigger = within(status).getByRole('button', { name: '10%' });

        expect(status.querySelector('[title], title')).toBeNull();
        fireEvent.pointerOver(trigger);
        const tooltip = screen.getByText('Hourly limit: 10%');
        expect(tooltip.parentElement).toBe(document.body);
        expect(tooltip.dataset.theme).toBe(status.dataset.theme);
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.pointerOut(trigger);
        expect(screen.queryByText('Hourly limit: 10%')).toBeNull();
    });
    it('opens available quota percentages, linear charts, and reset times on click', async () => {
        const selected = {
            ...account('work'),
            usageLimits: [
                { name: 'Codex', usedPercent: 28, windowSeconds: 18_000, resetAt: Date.now() + 180_000 },
                { name: 'Codex', usedPercent: 52, windowSeconds: 604_800, resetAt: Date.now() + 360_000 }
            ]
        };
        const h = harness([selected]);
        render(<CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="session-test" locale="en" text={text} />);

        const trigger = await screen.findByRole('button', { name: '72%' });
        fireEvent.pointerOver(trigger);
        expect(screen.getByText('5-hour limit: 72%')).toBeTruthy();
        fireEvent.click(trigger);

        expect(screen.queryByText('5-hour limit: 72%')).toBeNull();
        const popover = screen.getByRole('dialog');
        expect(within(popover).getByText('72%')).toBeTruthy();
        expect(within(popover).getByText('48%')).toBeTruthy();
        expect(
            [...popover.querySelectorAll('div[data-size][style*="--dsh-progress-value"]')].map(chart => chart.getAttribute('style'))
        ).toEqual([expect.stringContaining('--dsh-progress-value: 72%'), expect.stringContaining('--dsh-progress-value: 48%')]);
        expect(within(popover).getAllByText(/Resets in/)).toHaveLength(2);
    });
    it.each([true, false])('keeps quota visible after ten minutes with automatic refresh set to %s', async autoRefreshLimits => {
        vi.useFakeTimers();
        const stale = { ...account('work'), autoRefreshLimits, usageUpdatedAt: Date.now() - 600001 };
        const h = harness([stale]);
        await h.controller.load();
        await act(async () => {
            render(
                <CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="session-test" locale="en" text={text} />
            );
            await vi.advanceTimersByTimeAsync(0);
        });
        expect(screen.getByRole('button', { name: '10%' })).toBeTruthy();
        expect(h.remote.refreshUsage).not.toHaveBeenCalled();
    });
    it.each([true, false])('refreshes only the account selected on return (cached windows: %s)', async cached => {
        vi.useFakeTimers();
        const work = { ...account('work'), autoRefreshLimits: true, usageLimits: [] };
        const personal = { ...account('personal'), autoRefreshLimits: true, ...(cached ? {} : { usageLimits: [] }) };
        const h = harness([work, personal]);
        const pending = Promise.withResolvers<typeof h.snapshot>();
        h.remote.refreshUsage.mockReturnValueOnce(pending.promise);
        await act(async () => {
            render(<CodexQuotaDock controller={h.controller} directories={h.directories} sessionId="one" locale="en" text={text} />);
        });
        expect(h.remote.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(h.remote.refreshUsage.mock.calls[0]?.[1]?.aborted).toBe(true);
        act(() => h.select({ current: { provider: 'openai-hub', model: 'personal/gpt-6.2-sol' }, routable: true }));
        pending.reject(new Error('cancelled'));
        await vi.advanceTimersByTimeAsync(900_000);
        expect(h.remote.refreshUsage).toHaveBeenCalledOnce();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        await act(async () => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(2);
        expect(h.remote.refreshUsage).toHaveBeenLastCalledWith({ accountLabel: 'personal', automatic: true }, expect.any(AbortSignal));
    });
    it('accelerates only a selected model and honors hourly before five-hour and daily windows', () => {
        const value = account('work');
        expect(usageRefreshInterval(value)).toBe(300000);
        expect(usageRefreshInterval(value, 'gpt-6.2-sol')).toBe(60000);
        value.usageLimits.push({ name: 'Codex', usedPercent: 99, windowSeconds: 18000, resetAt: Date.now() + 1000 });
        value.usageLimits[0] = { name: 'Codex', usedPercent: 75, windowSeconds: 3600, resetAt: Date.now() + 5000 };
        expect(usageRefreshInterval(value, 'gpt-6.2-sol')).toBe(300000);
    });
    it('shares one timer per account, pauses hidden requests and refreshes once on return', async () => {
        vi.useFakeTimers();
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        const h = harness();
        const releaseCard = retainQuotaPolling(h.controller, 'work', 300000);
        const releaseDock = retainQuotaPolling(h.controller, 'work', 60000);
        await vi.advanceTimersByTimeAsync(60000);
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(1);
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(600000);
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(1);
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
        expect(h.remote.refreshUsage).toHaveBeenCalledTimes(2);
        expect(h.remote.refreshUsage).toHaveBeenLastCalledWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
        releaseCard();
        releaseDock();
    });
});
