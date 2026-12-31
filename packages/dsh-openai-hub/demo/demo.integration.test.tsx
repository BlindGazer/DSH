// @vitest-environment jsdom
import * as core from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import footerStyles from '../src/client/features/settings/codexFooterStyles.module.scss';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../src/shared/constants/testId.ts';
import { isolateHubDocument } from '../test/isolateHubDocument.ts';
import { callback } from './src/demoRemote.ts';
import { ocean } from './src/demoTheme.ts';
import { HubDemo } from './src/HubDemo.tsx';

beforeEach(isolateHubDocument);

function openSettings(panel: HTMLElement) {
    const settings = within(panel).getByRole('button', { name: /OpenAI Hub.*Home/ });
    fireEvent.click(settings);
}

afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('data-theme');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('shows the registered Proxy neighbor only above Hub in models', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('Данные макета'));
    const home = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-home`);
    const proxy = screen.getByTestId('proxy-footer-bar');
    expect(proxy.compareDocumentPosition(home) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(proxy).getByText('Настройки прокси')).toBeTruthy();
    expect(home.parentElement?.classList.contains(footerStyles.models ?? '')).toBe(true);
    fireEvent.click(screen.getByText('Страница плагина'));
    expect(screen.queryByTestId('proxy-footer-bar')).toBeNull();
    expect(screen.getByTestId(TestId.OpenAIHub.ModelsFooter).classList.contains(footerStyles.models ?? '')).toBe(false);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Back to models'));
    expect(within(screen.getByTestId('proxy-footer-bar')).getByText('Proxy settings')).toBeTruthy();
});

it('keeps the chat quota on the active shell scheme across light and Ocean', async () => {
    core.registerDshTheme(ocean);
    document.documentElement.setAttribute('data-theme', 'light');
    render(<HubDemo />);
    await screen.findByText('Home');
    fireEvent.click(screen.getByText('Квота в чате'));
    const dock = await screen.findByTestId(TestId.OpenAIHub.QuotaDock);
    expect(dock.dataset.theme).toBe('light');
    for (const scheme of ['dark', 'light']) {
        fireEvent.click(screen.getByText('Тема Океан'));
        expect(dock.closest('main')?.dataset.theme).toBe(scheme === 'dark' ? ocean.id : 'light');
        expect(dock.dataset.theme).toBe(scheme);
        expect(dock.textContent).toBe('82%');
    }
});

it('starts at the compact boundary and switches the Home limit without changing the selected width', async () => {
    render(<HubDemo />);
    const frame = (await screen.findByText('Home')).closest('[data-width]');
    expect(frame?.getAttribute('data-width')).toBe('540');
    expect(screen.queryByText(/559[.,]11/)).toBeNull();
    for (const width of [360, 539, 760, 540]) {
        fireEvent.click(screen.getByText(`${width} px`));
        expect(frame?.getAttribute('data-width')).toBe(String(width));
    }
    fireEvent.click(screen.getByText('Home: оставить один лимит'));
    await waitFor(() => expect(frame?.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(2));
    fireEvent.click(screen.getByText('Home: добавить второй лимит'));
    const home = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`);
    expect(home.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(2);
    expect(frame?.getAttribute('data-width')).toBe('540');
    fireEvent.click(screen.getByText('EN'));
    expect(within(home).getByText('Models: 4/13')).toBeTruthy();
    fireEvent.click(screen.getByText('Home: show one limit'));
    await waitFor(() => expect(frame?.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(2));
});

it('shows the hourly Work quota and keeps Home at one or two actual windows without a weekly placeholder', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Hourly and daily limits'));
    const work = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-work`);
    expect(within(work).getByText('10%')).toBeTruthy();
    const homeId = `${TestId.OpenAIHub.ModelsFooter}-openai-home`;
    const home = screen.getByTestId(homeId);
    expect(within(home).getByText('82%')).toBeTruthy();
    expect(within(home).getByText('68%')).toBeTruthy();
    openSettings(home);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('5-hour limit')).toBeTruthy();
    expect(dialog.getByText('Daily limit')).toBeTruthy();
    expect(dialog.queryByText('Weekly limit')).toBeNull();
    fireEvent.click(screen.getByTestId('dsh-modal-close'));
    fireEvent.click(screen.getByText('Home: show one limit'));
    const single = await screen.findByTestId(homeId);
    expect(single.querySelectorAll(`.${footerStyles.quotaIndicator}`)).toHaveLength(1);
    expect(within(single).getByText('82%')).toBeTruthy();
    expect(screen.queryByText('No data')).toBeNull();
});

it.each(['ru', 'en'] as const)('shows field help only on hover or keyboard focus in both dialogs (%s)', async locale => {
    render(<HubDemo />);
    const home = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`);
    if (locale === 'en') fireEvent.click(screen.getByText('EN'));
    const t = translateOpenAICodex.bind(undefined, locale);
    fireEvent.click(screen.getByText(t('addAccountWithCount', { count: 2 })));
    for (const form of ['add', 'rename']) {
        if (form === 'rename') {
            openSettings(home);
            fireEvent.click(screen.getByText(t('rename')));
        }
        for (const field of ['accountName', 'accountLabel'] as const) {
            const caption = screen.getByText(t(field), { selector: 'label' }).parentElement;
            if (!caption) throw new Error('Missing field caption');
            const required = form === 'add' && field === 'accountLabel';
            expect(screen.getByLabelText(t(field))).toHaveProperty('required', required);
            expect(within(caption).queryByText('*') !== null).toBe(required);
            const trigger = within(caption).getByRole('button');
            const hint = t(`${field}Hint`);
            expect(within(caption).getByRole('button', { name: hint })).toBe(trigger);
            expect(trigger.tabIndex).toBe(0);
            expect(screen.queryByText(hint)).toBeNull();
            fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
            expect(screen.getByText(hint)).toBeTruthy();
            fireEvent.pointerLeave(trigger);
            expect(screen.queryByText(hint)).toBeNull();
            fireEvent.keyDown(document, { key: 'Tab' });
            fireEvent.focus(trigger);
            expect(screen.getByText(hint)).toBeTruthy();
            fireEvent.blur(trigger);
            expect(screen.queryByText(hint)).toBeNull();
        }
        if (form === 'add') {
            fireEvent.click(screen.getByText(t('login')));
            expect(screen.getByText(t('requiredLabel'))).toBeTruthy();
            expect(document.activeElement).toBe(screen.getByLabelText(t('accountLabel')));
        } else {
            fireEvent.change(screen.getByLabelText(t('accountLabel')), { target: { value: 'new-home' } });
            expect(screen.getByText(t('labelWarning'))).toBeTruthy();
        }
        fireEvent.click(screen.getByText(t('cancel')));
    }
});

it('integrates the real Hub dialogs with local demo data, theme, locale and reset', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    document.documentElement.setAttribute('data-theme', 'light');
    render(<HubDemo />);
    const home = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`);
    const work = screen.getByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-work`);
    expect(within(home).getByText('Модели: 4/13')).toBeTruthy();
    expect(within(work).getByText('Модели: 4/13')).toBeTruthy();
    expect(home.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(2);
    expect(work.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(1);
    for (const ring of document.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)) {
        expect([ring.getAttribute('width'), ring.getAttribute('height')]).toEqual(['20', '20']);
    }
    fireEvent.click(screen.getByText('390 px'));
    expect(home.closest('[data-width]')?.getAttribute('data-width')).toBe('390');
    fireEvent.click(screen.getByText('Темная тема'));
    await waitFor(() => expect(home.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark'));
    fireEvent.click(screen.getByText('EN'));
    const t = translateOpenAICodex.bind(undefined, 'en');
    fireEvent.click(screen.getByText(t('addAccountWithCount', { count: 2 })));
    fireEvent.change(screen.getByLabelText(t('accountName')), { target: { value: 'North' } });
    fireEvent.click(screen.getByText(t('login')));
    expect(await screen.findByText('DEMO-0000')).toBeTruthy();
    expect(screen.getByText(/Sample QR/).nextElementSibling?.tagName).toBe('svg');
    fireEvent.click(screen.getByRole('link'));
    const north = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-north`);
    expect(within(north).getByText('North')).toBeTruthy();
    expect(within(north).queryByText('north')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('dsh-modal-card')).toBeNull());
    expect(screen.getByRole('complementary').textContent).toContain(t('loginComplete', { name: 'North' }));
    fireEvent.click(screen.getByText('Reset data'));
    await waitFor(() => expect(north.isConnected).toBe(false));
    const panel = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`);
    openSettings(panel);
    fireEvent.click(screen.getByText(t('rename')));
    expect(screen.getByLabelText<HTMLInputElement>(t('accountName')).value).toBe('Home');
    fireEvent.click(screen.getByText(t('cancel')));
    fireEvent.click(screen.getByText(t('editModels')));
    expect(screen.getByDisplayValue('Astra')).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
});

it('retries a synthetic browser sign-in without an extra callback, including after a locale change', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Retry browser sign-in'));
    const add = await screen.findByRole('button', { name: 'Add account (2)' });
    act(() => add.focus());
    fireEvent.click(add);
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Browser' } });
    fireEvent.click(screen.getByDisplayValue('browser-oauth'));
    const start = screen.getByText('Sign in with ChatGPT');
    act(() => start.focus());
    fireEvent.click(start);
    const field = await screen.findByLabelText('Paste the full redirect URL');
    expect(document.activeElement).toBe(screen.getByRole('link'));
    fireEvent.change(field, { target: { value: 'https://example.invalid/wrong' } });
    expect(screen.getByText(`Use only the demo URL ${callback}.`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Complete sign-in' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.change(field, { target: { value: callback } });
    const submit = screen.getByText('Complete sign-in');
    act(() => submit.focus());
    fireEvent.click(submit);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(document.activeElement).toBe(retry);
    expect(screen.getAllByText('Could not complete sign-in.')).toHaveLength(1);
    expect(screen.getByRole('dialog').textContent).toContain('You do not need to paste the redirect URL again.');
    expect(screen.queryByLabelText('Paste the full redirect URL')).toBeNull();
    expect(screen.getByRole('complementary').textContent).not.toContain(callback);
    fireEvent.click(screen.getByText('RU'));
    expect(retry.textContent).toBe('Повторить');
    expect(screen.getByRole('dialog').textContent).toContain('Вставлять адрес перенаправления заново не нужно.');
    // При выходе из окна Core переносит сообщение из диалога в новый узел страницы.
    vi.stubGlobal('innerHeight', 640);
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === add) return new DOMRect(30, 580, 360, 44);
        if (this.matches('aside[data-queued]')) return new DOMRect(16, 489, 388, 135);
        return new DOMRect();
    });
    const reveal = vi.fn();
    add.scrollIntoView = reveal;
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    onTestFinished(() => {
        vi.useRealTimers();
        rect.mockRestore();
    });
    await act(async () => {
        fireEvent.click(retry);
    });
    expect(screen.getByText('Browser')).toBeTruthy();
    expect(screen.queryByText('browser')).toBeNull();
    expect(document.activeElement).toBe(add);
    vi.advanceTimersToNextFrame();
    expect(screen.getByRole('complementary').hasAttribute('data-top')).toBe(false);
    expect(add.closest('[data-covered]')).toBeNull();
    expect(reveal).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });
    expect(network).not.toHaveBeenCalled();
});

it('shows a duplicate account exactly once across login, dismissal and reopening', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Account already connected'));
    fireEvent.click(await screen.findByText('Add account (2)'));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Another' } });
    fireEvent.click(screen.getByText('Sign in with ChatGPT'));
    fireEvent.click(await screen.findByRole('link'));
    const reason = translateOpenAICodex('en', 'accountAlreadyConnected');
    expect((await screen.findByRole('complementary')).textContent).toContain(reason);
    expect(screen.getByDisplayValue('Another')).toBeTruthy();
    await act(async () => {
        fireEvent.click(screen.getByText('Cancel'));
    });
    expect(screen.getAllByText(reason)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText(reason)).toBeNull();
    fireEvent.click(screen.getByText('Add account (2)'));
    expect(screen.queryByText(reason)).toBeNull();
});

it.each([
    ['Edit models', 'Save', 'modelsSaveFailed', undefined],
    ['Rename', 'Save', 'renameFailed', undefined],
    ['Delete account', 'Delete account', 'deleteFailed', 'accountDeleted'],
    ['Reset limit', 'Confirm reset', 'resetPending', 'resetSuccess']
] as const)('queues a single safe failure for %s and allows another attempt', async (open, submit, failure, success) => {
    const publish = vi.spyOn(core, 'publishNotification');
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Save failure'));
    openSettings(await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`));
    const button = screen.getAllByRole('button', { name: open })[0];
    if (!button) throw new Error('Missing action');
    fireEvent.click(button);
    const draft = screen.queryAllByRole('textbox')[0];
    if (draft) fireEvent.change(draft, { target: { value: 'Unpublished draft' } });
    const action = screen.getByRole('button', { name: submit });
    fireEvent.click(action);
    const notice = await screen.findByRole('complementary');
    expect(publish).toHaveBeenCalledOnce();
    expect(notice.textContent).not.toMatch(/Unpublished draft|Synthetic write failure/);
    const message = translateOpenAICodex('en', failure, { name: 'Home' });
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(notice.textContent).toContain(message);
    if (draft) expect(screen.getByDisplayValue('Unpublished draft')).toBe(draft);
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(action).toHaveProperty('disabled', false);
    await act(async () => action.click());
    expect(action.isConnected).toBe(false);
    if (success) {
        const result = screen.getByRole('complementary');
        expect(result.dataset.severity).toBe('success');
        expect(result.textContent).toContain(translateOpenAICodex('en', success, { name: 'Home' }));
        expect(publish).toHaveBeenCalledTimes(2);
        if (success === 'accountDeleted') {
            const add = screen.getByRole('button', { name: 'Add account' });
            expect(document.activeElement).toBe(add);
            const dismiss = within(result).getByRole('button', { name: 'Dismiss notification' });
            act(() => dismiss.focus());
            fireEvent.click(dismiss);
            expect(document.activeElement).toBe(add);
        }
    } else {
        expect(publish).toHaveBeenCalledOnce();
        expect(screen.queryByRole('complementary')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: open }));
        expect(screen.getByDisplayValue('Unpublished draft')).toBeTruthy();
    }
});

it('keeps the chat draft and a single queue across account, language and clipboard changes', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<HubDemo />);
    fireEvent.click(screen.getByText('Квота в чате'));
    fireEvent.change(screen.getByLabelText('Сообщение в чате'), { target: { value: 'Draft' } });
    fireEvent.click(screen.getByText('Очередь: 4 типа'));
    fireEvent.click(screen.getByText('Вернуться к моделям'));
    const gear = await screen.findByRole('button', { name: /OpenAI Hub.*Home/ });
    act(() => gear.focus());
    fireEvent.click(gear);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { code: 'KeyL', altKey: true });
    const notice = screen.getByRole('complementary');
    expect(notice.dataset.inline).toBe('true');
    fireEvent.click(within(notice).getByText('More: 3'));
    await act(async () => fireEvent.click(within(notice).getByRole('button', { name: 'Copy' })));
    expect(document.querySelector('details output')?.textContent).toBe(within(notice).getByRole('alert').textContent);
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(document.activeElement).toBe(gear);
    fireEvent.click(screen.getByText('Chat quota'));
    expect(screen.getByLabelText('Chat message')).toHaveProperty('value', 'Draft');
    expect(screen.getByRole('complementary').dataset.inline).toBeUndefined();
});

it('keeps draft errors local and the chat dock available on return without duplicating the account list', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('First save rejected'));
    fireEvent.click(await screen.findByText('Add account (2)'));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'New Office' } });
    const submit = screen.getByText('Sign in with ChatGPT');
    act(() => submit.focus());
    fireEvent.click(submit);
    expect((await screen.findByText(/This provider ID is already in use/)).previousElementSibling).toHaveProperty('value', 'new-office');
    expect(document.activeElement).toBe(screen.getByLabelText('Provider ID'));
    expect(submit).toHaveProperty('disabled', true);
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByText('Chat quota'));
    expect(await screen.findByTestId(TestId.OpenAIHub.QuotaDock)).toBeTruthy();
    expect(screen.queryByTestId(TestId.OpenAIHub.ModelsFooter)).toBeNull();
    await act(async () => {
        fireEvent.click(screen.getByText('Back to models'));
    });
    expect(screen.getAllByTestId(TestId.OpenAIHub.ModelsFooter)).toHaveLength(1);
    expect(screen.queryByTestId(TestId.OpenAIHub.QuotaDock)).toBeNull();
});

it('confirms the selected reset card and reuses its request after rename without browser storage', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Unknown reset result'));
    openSettings(await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`));
    const select = within(screen.getByRole('dialog')).getByTestId('dsh-select-trigger');
    fireEvent.click(select);
    const cards = within(screen.getByTestId('dsh-select-menu')).getAllByRole('button');
    expect(cards).toHaveLength(2);
    const second = cards.at(-1);
    if (!second) throw new Error('Missing second reset card');
    fireEvent.click(second);
    expect(select.textContent).toMatch(/^2\. /);
    const expiry = screen.getByText(/^Expires /).textContent;
    fireEvent.click(screen.getByText('Reset limit'));
    expect(screen.getByTestId('dsh-modal-card').textContent).toContain(expiry);
    fireEvent.click(screen.getByText('Confirm reset'));
    expect(await screen.findByText('Retry same reset')).toBeTruthy();
    expect(screen.queryByText('Reset limit')).toBeNull();
    expect(within(screen.getByRole('dialog')).queryByTestId('dsh-select-trigger')).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    fireEvent.click(screen.getByText('Rename'));
    fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'renamed' } });
    fireEvent.click(screen.getByText('Save'));
    const retry = await screen.findByText('Retry same reset');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.click(retry);
    expect(screen.getByTestId('dsh-modal-card').textContent).toContain(expiry);
    fireEvent.click(screen.getByText('Confirm reset'));
    expect(await screen.findByText('Available reset credits: 1')).toBeTruthy();
    expect(screen.queryByText('Retry same reset')).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
});

it('returns to the replacement Home gear after saving models and closing with a queued notice', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('Queue: 4 types'));
    const gear = await screen.findByRole('button', { name: /OpenAI Hub.*Home/ });
    act(() => gear.focus());
    fireEvent.click(gear);
    fireEvent.click(screen.getByText('Edit models'));
    fireEvent.change(screen.getByDisplayValue('Astra'), { target: { value: 'Edited' } });
    fireEvent.click(screen.getByText('Save'));
    await screen.findByText('Edit models');
    // Имитируем замену кнопки при пересборке списка оболочкой, без смены идентификатора аккаунта.
    const replacement = gear.cloneNode(true);
    gear.replaceWith(replacement);
    const count = screen.getByText(/^More: /).textContent;
    const copy = within(screen.getByRole('complementary')).getByRole('button', { name: 'Copy' });
    act(() => copy.focus());
    fireEvent.keyDown(copy, { key: 'Escape' });
    expect(document.activeElement).toBe(replacement);
    expect(screen.getByText(/^More: /).textContent).toBe(count);
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('retains order, name and selection across a catalog update and keeps new models enabled', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    openSettings(await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`));
    fireEvent.click(screen.getByText('Edit models'));
    const first = screen.getAllByRole('listitem')[0];
    if (!first) throw new Error('Missing first model');
    fireEvent.change(within(first).getByDisplayValue('Astra'), { target: { value: 'Custom model' } });
    fireEvent.click(within(first).getByRole('checkbox'));
    fireEvent.keyDown(within(first).getByRole('button'), { key: 'ArrowDown' });
    fireEvent.click(screen.getByText('Save'));
    await screen.findByText('Edit models');
    const footer = screen.getByTestId(TestId.OpenAIHub.ModalFooter);
    const refresh = await within(footer).findByTestId('dsh-icon-button');
    fireEvent.click(refresh);
    expect(await screen.findByText('Models: 4/14')).toBeTruthy();
    fireEvent.click(screen.getByText('Edit models'));
    const rows = screen.getAllByRole('listitem');
    const renamed = rows[1];
    const added = rows.at(-1);
    if (!renamed || !added) throw new Error('Missing models');
    expect(within(renamed).getByDisplayValue('Custom model')).toBeTruthy();
    expect(within(renamed).getByRole('checkbox')).toHaveProperty('checked', false);
    expect(within(added).getByDisplayValue('gpt-reserve')).toBeTruthy();
    expect(within(added).getByRole('checkbox')).toHaveProperty('checked', true);
});
