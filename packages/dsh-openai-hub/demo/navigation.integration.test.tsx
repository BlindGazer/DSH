// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestId } from '../src/shared/constants/testId.ts';
import { isolateHubDocument } from '../test/isolateHubDocument.ts';
import { HubDemo } from './src/HubDemo.tsx';
import { demoText } from './src/shared/constants/localizations/demo.ts';

beforeEach(isolateHubDocument);
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const { en } = demoText;
const footer = TestId.OpenAIHub.ModelsFooter;
const panel = () => within(screen.getByTestId(footer));
const home = () => screen.getByTestId(`${footer}-openai-home`);
const workToggle = () => within(screen.getByTestId(`${footer}-openai-work`)).getByRole('switch');
const dialog = () => screen.getByRole('dialog');

async function click(text: string) {
    await act(async () => screen.getByText(text).click());
}

async function start() {
    render(<HubDemo />);
    expect(screen.getByText(demoText.ru.transitions).textContent).toContain('Alt+P');
    await click('EN');
    await click(en.transitions);
    expect(screen.getByText(en.transitions).closest('details')?.open).toBe(true);
}

function expectCounts(snapshots: number, writes: number, quota: number, subscriptions: number) {
    const counters = screen.getByText(en.transitions).closest('details');
    if (!counters) throw new Error('Missing demo counters');
    expect(
        within(counters)
            .getAllByRole('status')
            .map(output => output.textContent)
    ).toEqual([
        `${en.snapshots}: ${snapshots}`,
        `${en.writes}: ${writes}`,
        `${en.quota}: ${quota}`,
        `${en.subscriptions}: ${subscriptions}`
    ]);
}

function openHome() {
    fireEvent.click(within(home()).getByRole('button', { name: /OpenAI Hub settings/ }));
}

async function switchEntry(target: HTMLElement, page: boolean) {
    const previous = dialog();
    await act(async () => {
        fireEvent.keyDown(target, { altKey: true, code: 'KeyP' });
    });
    expect(previous.isConnected).toBe(false);
    const slot = screen.getByTestId(footer).closest('[data-slot]');
    expect(slot?.getAttribute('data-slot')).toBe(page ? 'plugins.bundle.config' : 'settings.models.footer');
    expect(dialog().contains(document.activeElement)).toBe(true);
}

async function shortcut(code: string) {
    await act(async () => {
        fireEvent.keyDown(dialog(), { altKey: true, code });
    });
}

async function resumeTab() {
    for (const visibilityState of ['hidden', 'visible']) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: visibilityState });
        await act(async () => {
            fireEvent(document, new Event('visibilitychange'));
        });
    }
}

describe('Hub demo navigation', () => {
    it.each([false, true])('distinguishes a pending, failed and empty first read without a login (page: %s)', async page => {
        await start();
        if (page) await click(en.page);
        await click(en.firstRead);
        expect(panel().getByRole('status').textContent).toContain('Loading accounts...');
        expect(panel().queryByRole('button')).toBeNull();
        expectCounts(1, 0, 0, 2);
        await click(en.failCheck);
        expect(panel().getByRole('alert').textContent).toContain('Could not load accounts.');
        expect(document.activeElement).toBe(panel().getByRole('button', { name: 'Retry' }));
        expectCounts(1, 0, 0, 2);
        await click('Retry');
        expect(panel().queryByRole('alert')).toBeNull();
        expect(document.activeElement).toBe(within(home()).getByRole('button', { name: /OpenAI Hub settings/ }));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByRole('complementary')).toBeNull();
        expectCounts(2, 0, 0, 2);
        await click(en.firstRead);
        await click(en.completeCheck);
        expect(panel().getByText('Home')).toBeTruthy();
        expectCounts(1, 0, 0, 2);
        await click(en.empty);
        expect(panel().getByRole('button', { name: 'Add account' })).toBeTruthy();
        expect(panel().queryByRole('status')).toBeNull();
        expect(panel().queryByRole('alert')).toBeNull();
        expectCounts(1, 0, 0, 2);
    });

    it.each([false, true])('shows progress when joining a pending chat read after initial failure (page: %s)', async page => {
        await start();
        if (page) await click(en.page);
        await click(en.firstRead);
        await click(en.failCheck);
        expect(panel().getByRole('alert')).toBeTruthy();
        await click(en.chat);
        expect(screen.queryByTestId(TestId.OpenAIHub.QuotaDock)).toBeNull();
        expectCounts(2, 0, 0, 2);
        await click(page ? en.backPage : en.models);
        expect(panel().getByRole('status').textContent).toContain('Loading accounts...');
        expect(panel().queryByRole('button')).toBeNull();
        expectCounts(2, 0, 0, 2);
        if (page) {
            await click(en.failCheck);
            expect(panel().getByRole('alert')).toBeTruthy();
            await click('Retry');
        } else await click(en.completeCheck);
        expect(panel().getByText('Home')).toBeTruthy();
        expect(screen.queryByRole('complementary')).toBeNull();
        expectCounts(page ? 3 : 2, 0, 0, 2);
    });

    it('offers the first account above components on the Hub page only', async () => {
        await start();
        await click(en.empty);
        await click(en.page);
        const add = screen.getByRole('button', { name: 'Add account' });
        expect(add.closest('[data-slot]')?.getAttribute('data-slot')).toBe('plugins.bundle.config');
        expect(add.compareDocumentPosition(screen.getByText('Components')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expectCounts(1, 0, 0, 2);
        await click(en.otherPage);
        expect(screen.getByRole('heading', { name: 'Logger' })).toBeTruthy();
        expect(screen.getByText('Components')).toBeTruthy();
        expect(screen.queryByTestId(footer)).toBeNull();
        expectCounts(1, 0, 0, 1);
        await click(en.backPage);
        await click('Add account');
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'First' } });
        await switchEntry(screen.getByDisplayValue('First'), false);
        expect(screen.getByLabelText('Provider ID')).toHaveProperty('value', 'first');
        await switchEntry(dialog(), true);
        expectCounts(2, 0, 0, 2);
        await click('Sign in with ChatGPT');
        await act(async () => {
            fireEvent.click(screen.getByRole('link'));
        });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await click(en.models);
        expect(screen.getByText('First')).toBeTruthy();
        expect(screen.getByText('Write attempts: 1')).toBeTruthy();
    });

    it.each([true, false])('transfers a rename draft once, then discards cancelled changes (start on page: %s)', async page => {
        await start();
        if (page) await click(en.page);
        openHome();
        await click('Rename');
        const field = screen.getByLabelText('Display name');
        fireEvent.change(field, { target: { value: 'Office' } });
        await switchEntry(field, !page);
        expect(screen.getByDisplayValue('Office')).toBeTruthy();
        expectCounts(1, 0, 0, 2);
        await click('Save');
        expect(within(home()).getByText('Office')).toBeTruthy();
        await click('Rename');
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Discard' } });
        await click('Cancel');
        await switchEntry(dialog(), page);
        expect(within(home()).getByText('Office')).toBeTruthy();
        await click('Rename');
        expect(screen.getByLabelText('Display name')).toHaveProperty('value', 'Office');
        await click('Cancel');
        fireEvent.keyDown(dialog(), { key: 'Escape' });
        expect(document.activeElement).toBe(within(home()).getByRole('button', { name: /OpenAI Hub settings/ }));
        expectCounts(1, 1, 0, 2);
    });

    it('keeps a failed save editable in the other entry without writing again until retry', async () => {
        await start();
        await click(en.writeFailure);
        await click(en.page);
        openHome();
        await click('Rename');
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Studio' } });
        await click('Save');
        expect(screen.getByRole('alert').textContent).toContain('Home');
        // После отказа контроллер один раз сверяет данные с демо-службой.
        expectCounts(2, 1, 0, 2);
        await switchEntry(screen.getByDisplayValue('Studio'), false);
        expect(screen.getByDisplayValue('Studio')).toBeTruthy();
        expect(within(home()).getByText('Home')).toBeTruthy();
        expectCounts(2, 1, 0, 2);
        await click('Save');
        fireEvent.keyDown(dialog(), { key: 'Escape' });
        await click(en.page);
        await click(en.restart);
        expect(within(home()).getByText('Studio')).toBeTruthy();
        expectCounts(3, 2, 0, 2);
    });

    it('keeps model edits, order and selection through navigation, chat, reopening and client restart', async () => {
        await start();
        openHome();
        await click('Edit models');
        const first = screen.getByDisplayValue('Astra').closest('li');
        if (!first) throw new Error('Missing model row');
        fireEvent.click(within(first).getByRole('checkbox'));
        fireEvent.keyDown(within(first).getByRole('button'), { key: 'ArrowDown' });
        const name = within(first).getByDisplayValue('Astra');
        fireEvent.change(name, { target: { value: 'Star' } });
        await switchEntry(name, true);
        const checkDraft = () => {
            const second = within(dialog()).getAllByRole('listitem')[1];
            if (!second) throw new Error('Missing moved model');
            expect(within(second).getByDisplayValue('Star')).toBeTruthy();
            expect(within(second).getByRole('checkbox')).toHaveProperty('checked', false);
        };
        checkDraft();
        await click('Save');
        fireEvent.keyDown(dialog(), { key: 'Escape' });
        await click(en.models);
        expect(within(home()).getByText('Models: 3/13')).toBeTruthy();
        await click(en.chat);
        expect(screen.getByTestId('dsh-select-trigger').textContent).toContain('Home / Terra');
        expect(screen.getByTestId(TestId.OpenAIHub.QuotaDock).textContent).toBe('82%');
        await resumeTab();
        expect(screen.getByTestId(TestId.OpenAIHub.QuotaDock).textContent).toBe('81%');
        expectCounts(2, 1, 1, 2);
        await click(en.models);
        await click(en.close);
        expect(screen.queryByTestId(footer)).toBeNull();
        await resumeTab();
        expectCounts(3, 1, 1, 1);
        await click(en.reopen);
        expectCounts(4, 1, 1, 2);
        const previous = home();
        await click(en.restart);
        expect(previous.isConnected).toBe(false);
        expectCounts(5, 1, 1, 2);
        expect(within(home()).getByText('81%')).toBeTruthy();
        openHome();
        await click('Edit models');
        checkDraft();
        await switchEntry(dialog(), true);
        await resumeTab();
        expectCounts(5, 1, 2, 2);
    });

    it('polls a pending catalog once on tab return and stops while closed or after loading', async () => {
        await start();
        await click(en.loading);
        await click(en.page);
        await click(en.models);
        await resumeTab();
        expectCounts(2, 0, 0, 2);
        await click(en.close);
        await resumeTab();
        expectCounts(2, 0, 0, 1);
        await click(en.reopen);
        await click(en.finish);
        await resumeTab();
        expectCounts(3, 0, 0, 2);
    });

    it.each(['Home deletion', 'Work deletion', 'Work sign-in', 'pending Work sign-in'])(
        'never applies a stale confirmation after %s',
        async action => {
            await start();
            const work = action !== 'Home deletion';
            const name = work ? 'Work' : 'Home';
            if (work) {
                await click(en.expired);
                await click(en.page);
                const row = screen.getByTestId(`${footer}-openai-work`);
                fireEvent.click(within(row).getByRole('button', { name: action === 'Work deletion' ? 'Delete account' : 'Sign in' }));
            } else {
                openHome();
                await click('Delete account');
            }
            expect(dialog().textContent).toContain(name);
            const pending = action === 'pending Work sign-in';
            if (pending) {
                vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
                await act(async () => within(dialog()).getByRole('button', { name: 'Sign in' }).click());
                expect(within(dialog()).getByRole('link')).toBeTruthy();
            }
            await shortcut('KeyK');
            expect(screen.queryByTestId(footer)).toBeNull();
            expect(document.activeElement).toBe(screen.getByText(en.reopen));
            await click(en.replaceAccount.replace('{name}', name));
            await click(work ? en.checkModels : en.checkPage);
            expect(screen.getByText('Checking accounts...').closest('[role="status"]')).toBeTruthy();
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.queryByText(name)).toBeNull();
            expectCounts(pending ? 3 : 2, 0, 0, 2);
            await click(en.failCheck);
            expect(screen.getByRole('alert').textContent).toContain('Could not check accounts. Try again.');
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.queryByText(name)).toBeNull();
            await click('Retry');
            const replacement = screen.getByTestId(`${footer}-openai-${name.toLowerCase()}`);
            expect(within(replacement).getByText('Replacement')).toBeTruthy();
            expect(screen.queryByText('Delete this account and its settings?')).toBeNull();
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(replacement.contains(document.activeElement)).toBe(true);
            if (pending) {
                await act(async () => {
                    await vi.advanceTimersByTimeAsync(2100);
                });
            }
            expectCounts(pending ? 4 : 3, 0, 0, 2);
        }
    );

    it.each(['Home deletion', 'Work deletion', 'rename', 'models'])(
        'checks again after a delayed %s response on re-entry',
        async action => {
            await start();
            const work = action === 'Work deletion';
            if (work) await click(en.expired);
            await click(en.holdChange);
            if (!work) openHome();
            const deletion = action.endsWith('deletion');
            if (deletion) {
                fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
                await act(async () => within(dialog()).getByRole('button', { name: 'Delete account' }).click());
            } else {
                await click(action === 'rename' ? 'Rename' : 'Edit models');
                const field = action === 'rename' ? screen.getByLabelText('Display name') : screen.getByDisplayValue('Astra');
                fireEvent.change(field, { target: { value: 'Studio' } });
                await click('Save');
            }
            await shortcut('KeyK');
            await click(en.replaceAccount.replace('{name}', work ? 'Work' : 'Home'));
            await click(en.checkPage);
            expect(screen.queryByRole('dialog')).toBeNull();
            expectCounts(1, 1, 0, 2);
            expect(document.activeElement).toBe(screen.getByRole('button', { name: en.releaseChange }));
            await act(async () => fireEvent.keyDown(document.activeElement ?? document.body, { altKey: true, code: 'KeyD' }));
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.getByText('Checking accounts...')).toBeTruthy();
            expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull();
            expect(screen.queryAllByRole('complementary')).toHaveLength(deletion ? 1 : 0);
            await click(en.completeCheck);
            expect(screen.getByText('Replacement')).toBeTruthy();
            expect(screen.queryByRole('dialog')).toBeNull();
            expectCounts(2, 1, 0, 2);
        }
    );

    it.each(['Refresh models', 'Refresh usage'])('restores Home after %s and a check in either order', async action => {
        await start();
        await click(en.page);
        const models = action === 'Refresh models';
        for (const snapshotFirst of [false, true]) {
            await click(en.accounts);
            await click(en.holdChange);
            openHome();
            await act(async () => within(dialog()).getByRole('button', { name: action }).click());
            await shortcut('KeyK');
            await click(snapshotFirst ? en.checkPage : en.checkModels);
            expectCounts(2, 0, models ? 0 : 1, 2);
            if (snapshotFirst) {
                await click(en.completeCheck);
                await shortcut('KeyD');
            } else {
                await click(en.releaseChange);
                expect(screen.getByText('Checking accounts...')).toBeTruthy();
                await click(en.completeCheck);
                expectCounts(3, 0, models ? 0 : 1, 2);
                expect(screen.getByText('Checking accounts...')).toBeTruthy();
                await click(en.completeCheck);
            }
            expect(dialog().contains(document.activeElement)).toBe(true);
            expect(screen.queryAllByRole('complementary')).toHaveLength(models ? 1 : 0);
            expectCounts(3, 0, models ? 0 : 1, 2);
            if (models) fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
            fireEvent.keyDown(dialog(), { key: 'Escape' });
        }
    });

    it('only offers retry after the final reconciliation fails', async () => {
        await start();
        await click(en.holdChange);
        openHome();
        await act(async () => within(dialog()).getByRole('button', { name: 'Refresh usage' }).click());
        await shortcut('KeyK');
        await click(en.checkPage);
        await click(en.releaseChange);
        await click(en.completeCheck);
        expect(screen.queryByText('Retry')).toBeNull();
        await click(en.failCheck);
        expect(screen.getByText('Could not check accounts. Try again.')).toBeTruthy();
        await click('Retry');
        expect(dialog().contains(document.activeElement)).toBe(true);
        expectCounts(4, 0, 1, 2);
    });

    it('restores the same draft only after checking the original account', async () => {
        await start();
        openHome();
        await click('Rename');
        fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Draft only' } });
        await shortcut('KeyK');
        await click(en.checkPage);
        expect(screen.queryByRole('dialog')).toBeNull();
        await click(en.completeCheck);
        expect(within(dialog()).getByDisplayValue('Draft only')).toBeTruthy();
        expectCounts(2, 0, 0, 2);
    });

    it.each(['KeyW', 'KeyH'])('keeps the original reset retry after concurrent writes, releasing %s first', async first => {
        await start();
        await click(en.uncertain);
        openHome();
        await click('Reset limit');
        await click('Confirm reset');
        expect(within(dialog()).getByText('Retry same reset')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
        fireEvent.keyDown(dialog(), { key: 'Escape' });
        await click(en.holdWrites);
        fireEvent.click(workToggle());
        expect(screen.getByText(en.releaseWork)).toBeTruthy();
        openHome();
        await click('Rename');
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'office' } });
        await click('Save');
        expect(screen.getByText(en.releaseHome)).toBeTruthy();
        await switchEntry(dialog(), true);
        expectCounts(1, 3, 0, 2);
        await shortcut(first);
        await shortcut(first === 'KeyW' ? 'KeyH' : 'KeyW');
        expect(within(dialog()).getByText('office')).toBeTruthy();
        expect(workToggle().dataset.checked).toBe('false');
        expect(screen.getByText('Write attempts: 3')).toBeTruthy();
        await click('Retry same reset');
        await click('Confirm reset');
        expect(within(dialog()).getByText('Available reset credits: 1')).toBeTruthy();
        expect(screen.getByText('Write attempts: 4')).toBeTruthy();
    });

    it('recovers the same reset on restart before the rename acknowledgement', async () => {
        await start();
        await click(en.uncertain);
        openHome();
        await click('Reset limit');
        await click('Confirm reset');
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
        fireEvent.keyDown(dialog(), { key: 'Escape' });
        await click(en.holdWrites);
        openHome();
        await click('Rename');
        fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'office' } });
        await click('Save');
        await shortcut('KeyK');
        await click(en.restart);
        await click(en.releaseHome);
        fireEvent.click(screen.getByRole('button', { name: 'OpenAI Hub settings: Home' }));
        expectCounts(2, 2, 0, 2);
        await click('Retry same reset');
        await click('Confirm reset');
        expect(within(dialog()).getByText('Available reset credits: 1')).toBeTruthy();
        expectCounts(2, 3, 0, 2);
    });

    it('does not refresh a late fallback catalog after restarting the client', async () => {
        await start();
        await click(en.expired);
        await click(en.holdLogin);
        await click('Sign in');
        await act(async () => within(dialog()).getByRole('button', { name: 'Sign in' }).click());
        await shortcut('KeyK');
        await click(en.restart);
        await click(en.releaseLogin);
        expect(screen.getByText(`${en.requests}: 0`)).toBeTruthy();
        expectCounts(3, 1, 0, 2);
    });

    it('ignores a late model save failure after restarting the client', async () => {
        await start();
        await click(en.writeFailure);
        await click(en.holdModels);
        openHome();
        await click('Edit models');
        fireEvent.change(screen.getByDisplayValue('Astra'), { target: { value: 'Pending' } });
        await click('Save');
        await shortcut('KeyK');
        await click(en.restart);
        expectCounts(2, 1, 0, 2);
        await click(en.releaseModels);
        expectCounts(2, 1, 0, 2);
        expect(screen.queryByRole('complementary')).toBeNull();
        openHome();
        await click('Edit models');
        expect(screen.getByDisplayValue('Astra')).toBeTruthy();
    });
});
