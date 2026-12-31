// @vitest-environment jsdom
import * as core from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenAICodexController } from '../src/client/features/settings/openAICodexRuntime.ts';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { isolateHubDocument } from '../test/isolateHubDocument.ts';
import type { DemoScene } from './src/demoRemote.ts';
import { HubDemo } from './src/HubDemo.tsx';
import { demoText } from './src/shared/constants/localizations/demo.ts';

beforeEach(isolateHubDocument);
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const t = translateOpenAICodex.bind(undefined, 'en');
const en = demoText.en;
const home = () => screen.getByTestId('openai-hub-models-footer-openai-home');
const click = async (name: string) => {
    await act(async () => screen.getByRole('button', { name }).click());
};
const open = () => click('OpenAI Hub settings: Home');
const dismiss = () => click('Dismiss notification');
const release = (code: 'KeyR' | 'KeyD') => act(async () => fireEvent.keyDown(screen.getByRole('dialog'), { code, altKey: true }));

describe.each(['settings.models.footer', 'plugins.bundle.config'])('Hub account events in %s', slot => {
    const page = slot === 'plugins.bundle.config';
    async function scene(id: DemoScene) {
        const publish = vi.spyOn(core, 'publishNotification');
        render(<HubDemo />);
        await click('EN');
        if (page) await click(en.page);
        if (id !== 'accounts') await act(async () => screen.getByText(en[id]).click());
        expect(home().closest('[data-slot]')?.getAttribute('data-slot')).toBe(slot);
        expect(publish).not.toHaveBeenCalled();
        return publish;
    }

    it.each(['delayed', 'delayedFailure'] as const)('joins one %s request and reports only its final result', async id => {
        const publish = await scene(id);
        await click(en.background);
        expect(screen.getByText('Catalog requests: 1')).toBeTruthy();
        const work = within(screen.getByTestId('openai-hub-models-footer-openai-work')).getByRole('switch');
        const before = work.dataset.checked;
        await act(async () => work.click());
        expect(work.dataset.checked).not.toBe(before);
        await open();
        const refresh = screen.getByRole('button', { name: t('refreshCatalog') });
        refresh.focus();
        await click(t('refreshCatalog'));
        expect(document.activeElement).toBe(screen.getByRole('dialog'));
        expect(screen.getByText('Catalog requests: 1')).toBeTruthy();
        expect(publish).not.toHaveBeenCalled();
        await release('KeyR');
        expect(document.activeElement).toBe(refresh);
        expect(publish).toHaveBeenCalledOnce();
        expect(screen.getByText('Catalog requests: 1')).toBeTruthy();
        expect(work.dataset.checked).not.toBe(before);
        const success = id === 'delayed';
        expect(screen.getByRole('complementary').textContent).toContain(
            t(success ? 'catalogUpdated' : 'catalogRequestFailed', { name: 'Home' })
        );
        expect(within(home()).getByText(success ? 'Models: 5/14' : 'Models: 4/13')).toBeTruthy();
        await dismiss();
        if (!success) {
            await click(t('refreshCatalog'));
            expect(screen.getByText('Catalog requests: 2')).toBeTruthy();
            expect(publish).toHaveBeenCalledTimes(2);
            expect(screen.getByText('Model list for Home updated.')).toBeTruthy();
        }
    });

    it.each([
        ['delete rollback', false],
        ['delete rollback', true],
        ['rename', false],
        ['rename', true]
    ] as const)('retries a background request during %s (immediate: %s)', async (action, immediate) => {
        const publish = await scene('delayedFailure');
        await click(en.background);
        expect(screen.getByText('Catalog requests: 1')).toBeTruthy();
        const deleting = action === 'delete rollback';
        if (deleting) await act(async () => screen.getByText(en.holdChange).click());
        await open();
        if (deleting) {
            await click(t('deleteAccount'));
            await click(t('deleteAccount'));
        } else {
            await click(t('rename'));
            fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'office' } });
            await click(t('save'));
        }
        if (!immediate) await release('KeyR');
        expect(publish).not.toHaveBeenCalled();
        if (deleting) {
            await release('KeyD');
            expect(screen.getByRole('alert').textContent).toBe(t('deleteFailed', { name: 'Home' }));
            expect(publish).toHaveBeenCalledOnce();
            await dismiss();
            await click(t('cancel'));
        }
        const row = deleting ? home() : screen.getByTestId('openai-hub-models-footer-office');
        expect(within(row).getByText('Models: 4/13')).toBeTruthy();
        await click(t('refreshCatalog'));
        expect(screen.getByText('Catalog requests: 2')).toBeTruthy();
        if (immediate) await release('KeyR');
        expect(within(row).getByText('Models: 5/14')).toBeTruthy();
        expect(publish).toHaveBeenCalledTimes(deleting ? 2 : 1);
        expect(screen.getByText('Model list for Home updated.')).toBeTruthy();
    });

    it('stops polling after deletion interrupts the first catalog and permits a manual retry', async () => {
        vi.useFakeTimers();
        const publish = await scene('loading');
        expect(within(home()).getByText(t('catalogLoading'))).toBeTruthy();
        await act(async () => screen.getByText(en.holdChange).click());
        await open();
        await click(t('deleteAccount'));
        await click(t('deleteAccount'));
        await release('KeyD');
        expect(screen.getByRole('alert').textContent).toBe(t('deleteFailed', { name: 'Home' }));
        await dismiss();
        await click(t('cancel'));
        await act(async () => vi.advanceTimersByTimeAsync(2500));
        expect(within(home()).queryByText(t('catalogLoading'))).toBeNull();
        const snapshots = screen.getByText(/Snapshot requests:/).textContent;
        await act(async () => vi.advanceTimersByTimeAsync(5000));
        expect(screen.getByText(/Snapshot requests:/).textContent).toBe(snapshots);
        expect(publish).toHaveBeenCalledOnce();
        await click(t('refreshCatalog'));
        expect(within(home()).getByText('Models: 5/14')).toBeTruthy();
        expect(publish).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['fallback', 'catalogFallback'],
        ['storage', 'catalogStorageFailed']
    ] as const)('does not claim success for %s', async (id, message) => {
        const publish = await scene(id);
        await open();
        await click(t('refreshCatalog'));
        expect(screen.getByRole('alert').textContent).toBe(t(message, { name: 'Home' }));
        expect(within(home()).getByText('Models: 4/13')).toBeTruthy();
        expect(publish).toHaveBeenCalledOnce();
        await dismiss();
        await click(t('refreshCatalog'));
        expect(publish).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Model list for Home updated.')).toBeTruthy();
        expect(within(home()).getByText('Models: 5/14')).toBeTruthy();
    });

    it('keeps a late background failure silent on navigation, return and quota refresh', async () => {
        const publish = await scene('delayedFailure');
        await click(en.background);
        await click(en.chat);
        await click(en.release);
        await click(page ? en.backPage : en.models);
        await open();
        await click(t('refreshUsage'));
        expect(within(home()).getByText('Models: 4/13')).toBeTruthy();
        expect(publish).not.toHaveBeenCalled();
    });

    it.each([true, false])('restores focus only when the failed device step removes the focused link (%s)', async onLink => {
        const publish = await scene('duplicate');
        await click(t('addAccountWithCount', { count: 2 }));
        fireEvent.change(screen.getByLabelText(t('accountLabel')), { target: { value: 'test-demo' } });
        await click(t('login'));
        const link = screen.getByRole('link');
        const cancel = screen.getByRole('button', { name: t('cancel') });
        act(() => (onLink ? link : cancel).focus());
        await act(async () => fireEvent.click(link));
        expect(screen.getByDisplayValue('test-demo')).toBeTruthy();
        expect(publish).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(onLink ? screen.getByRole('button', { name: t('login') }) : cancel);
    });

    it('combines sign-in with a failed first catalog, then recovers quietly', async () => {
        const publish = await scene('loginCatalog');
        await click(t('signIn'));
        await act(async () =>
            within(screen.getByRole('dialog'))
                .getByRole('button', { name: t('signIn') })
                .click()
        );
        expect(publish).not.toHaveBeenCalled();
        await act(async () => fireEvent.click(screen.getByRole('link')));
        expect(screen.getByRole('alert').textContent).toBe(t('loginCatalogFailed', { name: 'Home' }));
        await dismiss();
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await click(en.recover);
        expect(within(home()).getByText('Models: 5/14')).toBeTruthy();
        await click(page ? en.models : en.page);
        await open();
        expect(publish).toHaveBeenCalledOnce();
        expect(screen.queryByRole('complementary')).toBeNull();
    });

    it('merges a late catalog into the open model draft and saves it without another refresh', async () => {
        const publish = await scene('delayed');
        await click(en.background);
        await open();
        await click(t('editModels'));
        const rows = within(screen.getByRole('dialog')).getAllByRole('listitem');
        expect(rows).toHaveLength(13);
        const first = rows[0];
        if (!first) throw new Error('Missing first model');
        const grip = within(first).getByRole('button');
        const modelId = grip.dataset.model;
        fireEvent.click(within(first).getByRole('checkbox'));
        fireEvent.keyDown(grip, { key: 'ArrowDown' });
        const field = within(first).getByDisplayValue('Astra');
        act(() => field.focus());
        fireEvent.change(field, { target: { value: 'Comet' } });
        await act(async () => fireEvent.keyDown(field, { code: 'KeyR', altKey: true }));
        expect(document.activeElement).toBe(field);
        expect(within(home()).getByText('Models: 5/14')).toBeTruthy();
        const checkModels = () => {
            const models = within(screen.getByRole('dialog')).getAllByRole('listitem');
            expect(models).toHaveLength(14);
            const edited = models[1];
            const added = models.at(-1);
            if (!edited || !added) throw new Error('Missing updated models');
            expect(within(edited).getByRole('button').dataset.model).toBe(modelId);
            expect(within(edited).getByDisplayValue('Comet')).toBeTruthy();
            expect(within(edited).getByRole('checkbox')).toHaveProperty('checked', false);
            expect(within(added).getByDisplayValue('gpt-reserve')).toBeTruthy();
            expect(within(added).getByRole('checkbox')).toHaveProperty('checked', true);
        };
        checkModels();
        await click(t('save'));
        expect(within(home()).getByText('Models: 4/14')).toBeTruthy();
        await click(t('editModels'));
        checkModels();
        expect(screen.getByText('Catalog requests: 1')).toBeTruthy();
        expect(publish).not.toHaveBeenCalled();
    });

    it('validates and edits a newly arrived model when its name conflicts with the draft', async () => {
        const publish = await scene('delayed');
        await click(en.background);
        await open();
        await click(t('editModels'));
        fireEvent.change(screen.getByDisplayValue('Astra'), { target: { value: 'gpt-reserve' } });
        const save = screen.getByRole('button', { name: t('save') });
        expect(save).toHaveProperty('disabled', false);
        await release('KeyR');
        expect(screen.getAllByText(t('duplicateModel'))).toHaveLength(2);
        expect(save).toHaveProperty('disabled', true);
        fireEvent.change(screen.getByLabelText('gpt-reserve'), { target: { value: 'Reserve' } });
        expect(save).toHaveProperty('disabled', false);
        await click(t('save'));
        await click(t('editModels'));
        expect(screen.getByLabelText('gpt-reserve')).toHaveProperty('value', 'Reserve');
        expect(screen.getByLabelText('gpt-6.3-astra')).toHaveProperty('value', 'gpt-reserve');
        expect(publish).not.toHaveBeenCalled();
    });

    it('shows distinct IDs only, keeps edits on write failure and saves quietly on retry', async () => {
        const publish = await scene('writeFailure');
        await open();
        await click(t('editModels'));
        fireEvent.change(screen.getByDisplayValue('Astra'), { target: { value: 'New Astra' } });
        await click(t('save'));
        expect(screen.getByRole('alert').textContent).toBe(t('modelsSaveFailed', { name: 'Home' }));
        expect(screen.getByDisplayValue('New Astra')).toBeTruthy();
        await dismiss();
        await click(t('save'));
        await click(t('editModels'));
        expect(screen.getByDisplayValue('New Astra')).toBeTruthy();
        await click(t('cancel'));
        await click(t('rename'));
        fireEvent.change(screen.getByLabelText(t('accountName')), { target: { value: 'OpenAI-Home' } });
        await click(t('save'));
        expect(within(home()).getByText('OpenAI-Home')).toBeTruthy();
        expect(within(home()).queryByText('openai-home')).toBeNull();
        expect(within(screen.getByRole('dialog')).queryByText('openai-home')).toBeNull();
        expect(publish).toHaveBeenCalledOnce();
    });

    it('distinguishes a rejected auto-refresh toggle from a silent retry and local validation', async () => {
        const publish = await scene('writeFailure');
        const toggle = within(home()).getByRole('switch');
        const update = vi.spyOn(OpenAICodexController.prototype, 'updateAccount');
        await act(async () => toggle.click());
        expect(screen.getByRole('alert').textContent).toBe(t('autoRefreshFailed', { name: 'Home' }));
        expect(toggle.dataset.checked).toBe('true');
        await dismiss();
        await act(async () => toggle.click());
        expect(toggle.dataset.checked).toBe('false');
        await open();
        await click(t('rename'));
        fireEvent.change(screen.getByLabelText(t('accountName')), { target: { value: 'Work' } });
        expect(screen.getByText(t('duplicateName'))).toBeTruthy();
        await click(t('cancel'));
        await click(t('editModels'));
        fireEvent.change(screen.getByDisplayValue('Astra'), { target: { value: 'Sol' } });
        expect(screen.getAllByText(t('duplicateModel'))).toHaveLength(2);
        expect(screen.getByRole('button', { name: t('save') })).toHaveProperty('disabled', true);
        expect(update).toHaveBeenCalledTimes(2);
        expect(publish).toHaveBeenCalledOnce();
    });

    it.each([
        ['accounts', 'resetSuccess', 'success'],
        ['uncertain', 'resetPending', 'warning'],
        ['unavailable', 'resetUnavailable', 'warning'],
        ['already_redeemed', 'resetAlreadyUsed', 'warning'],
        ['no_credit', 'resetNoCredit', 'warning'],
        ['nothing_to_reset', 'resetNothing', 'info'],
        ['account_changed', 'resetAccountChanged', 'warning']
    ] as const)('reports the %s reset outcome once and never replays it', async (id, key, severity) => {
        const publish = await scene(id);
        const consume = vi.spyOn(OpenAICodexController.prototype, 'consumeReset');
        await open();
        await click(t('resetUse'));
        await click(t('cancel'));
        await click(t('resetUse'));
        expect(publish).not.toHaveBeenCalled();
        expect(consume).not.toHaveBeenCalled();
        await click(t('confirm'));
        const notice = screen.getByRole('complementary');
        expect(notice.dataset.severity).toBe(severity);
        const message = t(key, { name: 'Home' });
        expect(within(notice).getByText(message)).toBeTruthy();
        await dismiss();
        expect(screen.queryByText(message)).toBeNull();
        fireEvent.keyDown(document, { key: 'Escape' });
        await click(page ? en.models : en.page);
        await open();
        expect(screen.queryByText(message)).toBeNull();
        expect(consume).toHaveBeenCalledOnce();
        expect(publish).toHaveBeenCalledOnce();
        if (id === 'account_changed') expect(screen.queryByText(t('resetRetry'))).toBeNull();
        if (id === 'uncertain') {
            await click(t('refreshCatalog'));
            expect(within(home()).getByText('Models: 5/14')).toBeTruthy();
            await dismiss();
            expect(consume).toHaveBeenCalledOnce();
            await click(t('resetRetry'));
            expect(screen.getByText(t('resetRetryConfirm'))).toBeTruthy();
            await click(t('confirm'));
            expect(consume).toHaveBeenCalledTimes(2);
            expect(consume.mock.calls[1]).toEqual(consume.mock.calls[0]);
            expect(publish).toHaveBeenCalledTimes(3);
            expect(screen.getByText(t('resetSuccess', { name: 'Home' }))).toBeTruthy();
        }
    });

    it('requires a new confirmation after signing in to another account with matching card IDs', async () => {
        const publish = await scene('resetSignIn');
        const consume = vi.spyOn(OpenAICodexController.prototype, 'consumeReset');
        await open();
        await click(t('resetUse'));
        await click(t('confirm'));
        expect(screen.getByText(t('resetPending', { name: 'Home' }))).toBeTruthy();
        await dismiss();
        fireEvent.keyDown(document, { key: 'Escape' });
        await click(t('signIn'));
        await act(async () =>
            within(screen.getByRole('dialog'))
                .getByRole('button', { name: t('signIn') })
                .click()
        );
        await act(async () => fireEvent.click(screen.getByRole('link')));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await dismiss();
        await click(page ? en.models : en.page);
        await open();
        expect(screen.queryByText(t('resetRetry'))).toBeNull();
        await click(t('resetUse'));
        expect(screen.getByText(t('resetConfirm'))).toBeTruthy();
        expect(consume).toHaveBeenCalledOnce();
        expect(publish).toHaveBeenCalledTimes(2);
        await click(t('confirm'));
        const [first, second] = consume.mock.calls;
        expect(second?.[0].creditId).toBe(first?.[0].creditId);
        expect(second?.[0].resetScope).not.toBe(first?.[0].resetScope);
        expect(second?.[0].idempotencyKey).not.toBe(first?.[0].idempotencyKey);
        expect(screen.getByText(t('resetSuccess', { name: 'Home' }))).toBeTruthy();
        expect(publish).toHaveBeenCalledTimes(3);
    });

    it.each(['delayed', 'delayedFailure'] as const)('separates Work from a %s Home catalog after reusing its ID', async id => {
        const publish = await scene(id);
        await click(en.background);
        await open();
        await click(t('rename'));
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'office' } });
        await click(t('save'));
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        await click('OpenAI Hub settings: Work');
        await click(t('rename'));
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'openai-home' } });
        await click(t('save'));
        if (id === 'delayed') {
            await release('KeyR');
            expect(within(home()).getByText('Models: 4/13')).toBeTruthy();
        }
        await click(t('refreshCatalog'));
        expect(screen.getByText('Catalog requests: 2')).toBeTruthy();
        if (id === 'delayedFailure') await release('KeyR');
        expect(publish).toHaveBeenCalledOnce();
        expect(screen.getByText('Model list for Work updated.')).toBeTruthy();
        expect(within(home()).getByText('Models: 5/14')).toBeTruthy();
        expect(within(screen.getByTestId('openai-hub-models-footer-office')).getByText('Models: 4/13')).toBeTruthy();
    });

    it('does not delete on cancel or replay a failed deletion on retry', async () => {
        const publish = await scene('writeFailure');
        const remove = vi.spyOn(OpenAICodexController.prototype, 'deleteAccount');
        await open();
        await click(t('deleteAccount'));
        await click(t('cancel'));
        expect(remove).not.toHaveBeenCalled();
        expect(publish).not.toHaveBeenCalled();
        await click(t('deleteAccount'));
        await click(t('deleteAccount'));
        expect(remove).toHaveBeenCalledExactlyOnceWith('openai-home');
        expect(screen.getByRole('alert').textContent).toBe(t('deleteFailed', { name: 'Home' }));
        expect(publish).toHaveBeenCalledOnce();
        await dismiss();
        await click(t('deleteAccount'));
        expect(remove).toHaveBeenCalledTimes(2);
        expect(publish).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Account Home deleted.')).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: t('addAccount') }));
    });
});
