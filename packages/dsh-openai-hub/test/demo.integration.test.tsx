// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { callback } from '../demo/src/demoRemote.ts';
import { HubDemo } from '../demo/src/HubDemo.tsx';
import footerStyles from '../src/client/features/settings/codexFooterStyles.module.scss';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../src/shared/constants/testId.ts';

function openSettings(panel: HTMLElement) {
    const settings = within(panel)
        .getAllByRole('button', { name: '' })
        .find(button => !button.hasAttribute('data-checked'));
    if (!settings) throw new Error('Missing settings button');
    fireEvent.click(settings);
}

afterEach(async () => {
    for (let index = 0; index < 8 && screen.queryByRole('complementary'); index++) {
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /Dismiss notification|Закрыть уведомление/ }));
        });
    }
    cleanup();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-input-modality');
    vi.unstubAllGlobals();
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
    expect(await screen.findByText('north')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('dsh-modal-card')).toBeNull());
    expect(screen.getByRole('complementary').textContent).toContain(t('loginComplete'));
    fireEvent.click(screen.getByText('Reset data'));
    await waitFor(() => expect(screen.queryByText('north')).toBeNull());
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
    fireEvent.click(await screen.findByText('Add account (2)'));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Browser' } });
    fireEvent.click(screen.getByDisplayValue('browser-oauth'));
    fireEvent.click(screen.getByText('Sign in with ChatGPT'));
    const field = await screen.findByLabelText('Paste the full redirect URL');
    fireEvent.change(field, { target: { value: callback } });
    fireEvent.click(screen.getByText('Complete sign-in'));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByLabelText('Paste the full redirect URL')).toBeNull();
    expect(screen.getByRole('complementary').textContent).not.toContain(callback);
    fireEvent.click(screen.getByText('RU'));
    expect(retry.textContent).toBe('Повторить');
    fireEvent.click(retry);
    expect(await screen.findByText('browser')).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
});

it('keeps draft errors local and the chat dock available on return without duplicating the account list', async () => {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText('First save rejected'));
    fireEvent.click(await screen.findByText('Add account (2)'));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'New Office' } });
    fireEvent.click(screen.getByText('Sign in with ChatGPT'));
    expect((await screen.findByText(/This provider ID is already in use/)).previousElementSibling).toHaveProperty('value', 'new-office');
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
    const cards = screen.getAllByText('Reset limit');
    expect(cards).toHaveLength(2);
    const second = cards.at(-1);
    if (!second) throw new Error('Missing second reset card');
    const expiry = second.previousElementSibling?.textContent;
    expect(expiry).toMatch(/^Expires /);
    fireEvent.click(second);
    expect(screen.getByTestId('dsh-modal-card').textContent).toContain(expiry);
    fireEvent.click(screen.getByText('Confirm reset'));
    expect(await screen.findByText('Retry same reset')).toBeTruthy();
    expect(screen.getByText('Reset limit')).toHaveProperty('disabled', true);
    expect(window.sessionStorage.length).toBe(0);
    fireEvent.click(screen.getByText('Rename'));
    fireEvent.change(screen.getByLabelText('Provider ID'), { target: { value: 'renamed' } });
    fireEvent.click(screen.getByText('Save'));
    fireEvent.click(await screen.findByText('Retry same reset'));
    expect(screen.getByTestId('dsh-modal-card').textContent).toContain(expiry);
    fireEvent.click(screen.getByText('Confirm reset'));
    expect(await screen.findByText('Available reset credits: 1')).toBeTruthy();
    expect(screen.queryByText('Retry same reset')).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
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
