// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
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

afterEach(() => {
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
    for (const width of [539, 760, 540]) {
        fireEvent.click(screen.getByText(`${width} px`));
        expect(frame?.getAttribute('data-width')).toBe(String(width));
    }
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
    expect(home.querySelectorAll(`.${footerStyles.quotaIndicator} > svg`)).toHaveLength(1);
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
    expect(await screen.findByText('north')).toBeTruthy();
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
