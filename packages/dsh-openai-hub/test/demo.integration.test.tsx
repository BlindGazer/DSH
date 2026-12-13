// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HubDemo } from '../demo/src/HubDemo.tsx';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../src/shared/constants/testId.ts';

afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('data-theme');
    vi.unstubAllGlobals();
});

it('integrates the real Hub dialogs with local demo data, theme, locale and reset', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    document.documentElement.setAttribute('data-theme', 'light');
    render(<HubDemo />);
    const home = await screen.findByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-home`);
    const work = screen.getByTestId(`${TestId.OpenAIHub.ModelsFooter}-openai-work`);
    expect(within(home).getByText('Модели: 4/11')).toBeTruthy();
    expect(within(work).getByText('Модели: 3/11')).toBeTruthy();
    expect(home.querySelectorAll('.dsh-circular-progress')).toHaveLength(2);
    expect(work.querySelectorAll('.dsh-circular-progress')).toHaveLength(1);
    for (const ring of document.querySelectorAll('.dsh-circular-progress')) {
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
    const settings = within(panel)
        .getAllByRole('button', { name: '' })
        .find(button => !button.hasAttribute('data-checked'));
    if (!settings) throw new Error('Missing settings button');
    fireEvent.click(settings);
    fireEvent.click(screen.getByText(t('rename')));
    expect(screen.getByLabelText<HTMLInputElement>(t('accountName')).value).toBe('home');
    fireEvent.click(screen.getByText(t('cancel')));
    fireEvent.click(screen.getByText(t('editModels')));
    expect(screen.getByDisplayValue('Astra')).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
});
