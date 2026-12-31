// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DemoScene, demoRemote } from '../demo/src/demoRemote.ts';
import { CodexModelsFooterEntry } from '../src/client/features/settings/CodexModelsFooterEntry.tsx';
import { OpenAICodexController } from '../src/client/features/settings/openAICodexRuntime.ts';
import { PendingResets } from '../src/client/features/settings/pendingResets.ts';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import type { OpenAICodexSnapshot } from '../src/shared/remote.ts';
import { isolateHubDocument } from './isolateHubDocument.ts';

beforeEach(isolateHubDocument);
afterEach(async () => {
    cleanup();
    await Promise.resolve();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const button = (name: string) => screen.getByRole('button', { name });
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pressEscape = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
const advance = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
const gear = 'OpenAI Hub settings: Home';
const switches = () => screen.getAllByRole('switch', { name: /Home/ });

async function setup(scene: DemoScene = 'accounts', both = false) {
    vi.useFakeTimers();
    const { remote } = demoRemote(true, scene, () => undefined);
    const snapshot = vi.spyOn(remote, 'snapshot');
    const controller = new OpenAICodexController(remote, new PendingResets(false));
    const subscribe = controller.subscribe;
    let subscriptions = 0;
    vi.spyOn(controller, 'subscribe').mockImplementation(notify => {
        subscriptions++;
        const release = subscribe(notify);
        return () => {
            subscriptions--;
            release();
        };
    });
    const panel = (key: string, locale: 'ru' | 'en' = 'en') => (
        <CodexModelsFooterEntry key={key} controller={controller} locale={locale} text={translateOpenAICodex.bind(undefined, locale)} />
    );
    const view = render(
        <StrictMode>
            {panel('models')}
            {both && panel('page')}
        </StrictMode>
    );
    await advance(0);
    expect(subscriptions).toBe(1);
    expect(snapshot).toHaveBeenCalledOnce();
    const current = controller.getSnapshot().snapshot;
    if (!current) throw new Error('Missing startup snapshot');
    return {
        controller,
        remote,
        snapshot,
        current,
        leave: () => view.rerender(<StrictMode />),
        only: (key: string, locale: 'ru' | 'en' = 'en') => view.rerender(<StrictMode>{panel(key, locale)}</StrictMode>),
        close: async () => {
            view.unmount();
            await advance(0);
            expect(subscriptions).toBe(0);
        }
    };
}

describe('Hub settings on one client connection', () => {
    it('keeps the open editor and draft after a background snapshot failure', async () => {
        const h = await setup();
        fireEvent.click(button(gear));
        fireEvent.click(button('Rename'));
        change('Display name', 'Draft');
        const input = screen.getByDisplayValue('Draft');
        h.snapshot.mockRejectedValueOnce(new Error('Offline'));
        await act(async () => h.controller.load(true));
        expect(screen.getByDisplayValue('Draft')).toBe(input);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.queryByText('Retry')).toBeNull();
        expect(h.snapshot).toHaveBeenCalledTimes(2);
        await h.close();
    });

    it('transfers a single dialog and keeps the catalog deadline across overlapping slots', async () => {
        const add = vi.spyOn(document, 'addEventListener');
        const remove = vi.spyOn(document, 'removeEventListener');
        const h = await setup('loading', true);
        const gears = screen.getAllByRole('button', { name: gear });
        expect(gears).toHaveLength(2);
        const page = gears.at(-1);
        if (!page) throw new Error('Missing page');
        fireEvent.click(page);
        fireEvent.click(button('Rename'));
        change('Display name', 'Studio');
        await advance(2300);
        h.only('models');
        expect(screen.getByDisplayValue('Studio')).toBeTruthy();
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        await advance(200);
        expect(h.snapshot).toHaveBeenCalledTimes(2);
        pressEscape();
        pressEscape();
        expect(document.activeElement).toBe(button(gear));
        const listeners = add.mock.calls.filter(([event]) => event === 'visibilitychange');
        expect(listeners).toHaveLength(1);
        await h.close();
        expect(remove).toHaveBeenCalledWith('visibilitychange', listeners[0]?.[1]);
        await advance(10000);
        expect(h.snapshot).toHaveBeenCalledTimes(2);
    });

    it('keeps one login attempt and its polling deadline, then cancels and forgets the draft', async () => {
        const h = await setup('empty');
        const login = vi.spyOn(h.remote, 'startLogin');
        const cancel = vi.spyOn(h.remote, 'cancelLogin');
        fireEvent.click(button('Add account'));
        change('Display name', 'Studio');
        h.only('page');
        expect(screen.getByDisplayValue('studio')).toBeTruthy();
        await act(async () => button('Sign in with ChatGPT').click());
        expect(h.snapshot).toHaveBeenCalledTimes(2);
        for (let i = 0; i < 5; i++) {
            await advance(750);
            h.only(i % 2 ? 'page' : 'models');
            expect(screen.getByText('DEMO-0000')).toBeTruthy();
            await advance(250);
            expect(h.snapshot).toHaveBeenCalledTimes(3 + i);
        }
        expect(login).toHaveBeenCalledOnce();
        await act(async () => button('Cancel').click());
        expect(document.activeElement).toBe(button('Add account'));
        expect(cancel).toHaveBeenCalledOnce();
        h.only('page');
        fireEvent.click(button('Add account'));
        expect(screen.getByLabelText('Display name')).toHaveProperty('value', '');
        await advance(4000);
        expect(h.snapshot).toHaveBeenCalledTimes(7);
    });

    it('does not unlock a pending rename on remount, and translates the late rejection', async () => {
        const h = await setup();
        const response = Promise.withResolvers<OpenAICodexSnapshot>();
        const update = vi.spyOn(h.remote, 'updateAccount').mockReturnValueOnce(response.promise);
        fireEvent.click(button(gear));
        fireEvent.click(button('Rename'));
        change('Display name', 'Studio');
        change('Provider ID', 'studio');
        fireEvent.click(button('Save'));
        h.only('page');
        pressEscape();
        expect(button('Working...')).toHaveProperty('disabled', true);
        fireEvent.click(button('Working...'));
        h.only('models', 'ru');
        await act(async () => response.resolve({ ...h.current, accountErrors: { displayName: 'duplicateName' } }));
        expect(screen.getByText(translateOpenAICodex('ru', 'duplicateName'))).toBeTruthy();
        expect(update).toHaveBeenCalledOnce();
        h.only('page');
        change('Display name', 'Office');
        await act(async () => button('Save').click());
        expect(update).toHaveBeenCalledTimes(2);
        expect(document.activeElement).toBe(button('Rename'));
        pressEscape();
        expect(document.activeElement).toBe(button('OpenAI Hub settings: Office'));
    });

    it('does not supersede an ID change on a later mount or at the catalog deadline', async () => {
        const h = await setup('loading');
        const response = Promise.withResolvers<OpenAICodexSnapshot>();
        const update = vi.spyOn(h.remote, 'updateAccount').mockReturnValueOnce(response.promise);
        fireEvent.click(button(gear));
        fireEvent.click(button('Rename'));
        change('Provider ID', 'studio');
        fireEvent.click(button('Save'));
        expect(button('Working...')).toHaveProperty('disabled', true);
        h.leave();
        await advance(1000);
        h.only('page');
        await advance(2500);
        expect(h.snapshot).toHaveBeenCalledOnce();
        expect(screen.getByText('Checking accounts...')).toBeTruthy();
        expect(screen.queryByRole('dialog')).toBeNull();
        const accounts = h.current.accounts.map(item => (item.displayName === 'Home' ? { ...item, accountLabel: 'studio' } : item));
        h.snapshot.mockResolvedValueOnce({ ...h.current, accounts });
        await act(async () => response.resolve({ ...h.current, accounts }));
        expect(h.snapshot).toHaveBeenCalledTimes(2);
        expect(update).toHaveBeenCalledOnce();
        expect(screen.getByTestId('openai-hub-account-studio')).toBeTruthy();
        expect(document.activeElement).toBe(button('Rename'));
    });

    it('holds a single model write and keeps the modified name on failure after a slot change', async () => {
        const h = await setup();
        const response = Promise.withResolvers<OpenAICodexSnapshot>();
        const save = vi.spyOn(h.remote, 'saveModels').mockReturnValueOnce(response.promise);
        fireEvent.click(button(gear));
        fireEvent.click(button('Edit models'));
        fireEvent.change(screen.getByDisplayValue('Astra'), { target: { value: 'Draft' } });
        fireEvent.click(button('Save'));
        h.only('page');
        expect(button('Working...')).toHaveProperty('disabled', true);
        await act(async () => response.reject(new Error('Synthetic refusal')));
        h.only('models');
        expect(screen.getByDisplayValue('Draft')).toBeTruthy();
        expect(save).toHaveBeenCalledOnce();
        await act(async () => button('Save').click());
        expect(save).toHaveBeenCalledTimes(2);
        expect(document.activeElement).toBe(button('Edit models'));
    });

    it('locks the same toggle on both surfaces and shares its one-time request until the last unmount', async () => {
        const h = await setup('usage', true);
        const response = Promise.withResolvers<OpenAICodexSnapshot>();
        const usage = Promise.withResolvers<OpenAICodexSnapshot>();
        const update = vi.spyOn(h.remote, 'updateAccount').mockReturnValueOnce(response.promise);
        const refresh = vi.spyOn(h.remote, 'refreshUsage').mockReturnValueOnce(usage.promise);
        const first = switches().at(0);
        if (!first) throw new Error('Missing switch');
        fireEvent.click(first);
        expect(switches()).toHaveLength(2);
        for (const control of switches()) {
            expect(control).toHaveProperty('disabled', true);
            fireEvent.click(control);
        }
        h.only('page');
        expect(update).toHaveBeenCalledOnce();
        const enabled = { ...h.current, accounts: h.current.accounts.map(item => ({ ...item, autoRefreshLimits: true })) };
        await act(async () => response.resolve(enabled));
        h.only('models');
        expect(refresh).toHaveBeenCalledOnce();
        const signal = refresh.mock.calls[0]?.[1];
        expect(signal?.aborted).toBe(false);
        await h.close();
        expect(signal?.aborted).toBe(true);
        usage.resolve(enabled);
    });

    it('retains the card quota deadline and in-flight request without a chat, even under StrictMode', async () => {
        const h = await setup();
        const pending = Promise.withResolvers<OpenAICodexSnapshot>();
        const refresh = vi.spyOn(h.remote, 'refreshUsage').mockReturnValueOnce(pending.promise);
        fireEvent.click(button(gear));
        await advance(299999);
        h.only('page');
        await advance(1);
        h.only('models');
        await advance(300000);
        expect(refresh).toHaveBeenCalledOnce();
        const signal = refresh.mock.calls[0]?.[1];
        expect(signal?.aborted).toBe(false);
        await act(async () => h.controller.dispose());
        expect(signal?.aborted).toBe(true);
        await h.close();
        pending.resolve(h.current);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('stops polling and hides the old sign-in link even if the service still reports waiting after a replacement', async () => {
        const h = await setup('expired');
        fireEvent.click(button('Sign in'));
        await act(async () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }).click());
        const waiting = h.controller.getSnapshot().snapshot;
        if (waiting?.status !== 'waiting') throw new Error('Expected pending sign-in');
        h.leave();
        await advance(0);
        const accounts = waiting.accounts.map(item => ({ ...item, resetScope: crypto.randomUUID() }));
        h.snapshot.mockResolvedValue({ ...waiting, accounts });
        h.only('page');
        await advance(2100);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByRole('link')).toBeNull();
        expect(h.snapshot).toHaveBeenCalledTimes(3);
    });

    it('recovers a persisted retry by scope, never by a reused label or card alone', async () => {
        const h = await setup();
        const [home, work] = h.current.accounts;
        if (!home?.resetScope || !work?.resetScope) throw new Error('Missing account scopes');
        const request = {
            accountLabel: home.accountLabel,
            resetScope: home.resetScope,
            creditId: 'selected',
            idempotencyKey: crypto.randomUUID(),
            confirmed: true
        } as const;
        const restored = new PendingResets();
        try {
            new PendingResets().set(request);
            expect(restored.restore({ ...work, accountLabel: home.accountLabel })).toBeUndefined();
            const office = { ...home, accountLabel: 'office' };
            expect(restored.restore(office)).toEqual({ ...request, accountLabel: 'office' });
            expect(new PendingResets().get(home.accountLabel)).toBeUndefined();
            expect(new PendingResets().restore(office)).toEqual({ ...request, accountLabel: 'office' });
        } finally {
            restored.clear(home.accountLabel);
            restored.clear('office');
        }
    });

    it('never reopens a destructive confirmation for a new account with the same label', async () => {
        const h = await setup();
        fireEvent.click(button(gear));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete account' }));
        h.only('page');
        expect(screen.getByRole('dialog', { name: 'Delete account' })).toBeTruthy();
        h.snapshot.mockResolvedValueOnce({ ...h.current, accounts: [] });
        await act(async () => h.controller.load(true));
        await act(async () => h.controller.load(true));
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(button(gear));
        expect(screen.getByRole('dialog', { name: 'OpenAI Hub: Home' })).toBeTruthy();
    });
});
