// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { translateOpenAICodex } from '../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../src/shared/constants/testId.ts';
import { isolateHubDocument } from '../test/isolateHubDocument.ts';
import { HubDemo } from './src/HubDemo.tsx';

beforeEach(isolateHubDocument);
afterEach(cleanup);

const t = translateOpenAICodex.bind(undefined, 'en');
const home = `${TestId.OpenAIHub.ModelsFooter}-openai-home`;

function chooseModel(label: string) {
    fireEvent.click(screen.getByTestId('dsh-select-trigger'));
    fireEvent.click(screen.getByText(label));
}

async function openScene(name: string) {
    render(<HubDemo />);
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(screen.getByText(name));
    return screen.findByTestId(home);
}

it('finishes a pending catalog and distinguishes silent background failures from manual updates', async () => {
    const panel = await openScene('Loading catalog');
    expect(within(panel).getByText(t('catalogLoading'))).toBeTruthy();
    fireEvent.click(screen.getByText('Finish loading'));
    expect(await within(panel).findByText('Models: 5/14')).toBeTruthy();
    expect(within(panel).queryByText(t('catalogLoading'))).toBeNull();
    fireEvent.click(screen.getByText('Catalog error'));
    const next = await screen.findByTestId(home);
    fireEvent.click(screen.getByText('Refresh catalog in background'));
    expect(await screen.findByText('Catalog unavailable. The list is unchanged.')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(within(next).getByRole('button', { name: 'OpenAI Hub settings: Home' }));
    fireEvent.click(within(screen.getByTestId(TestId.OpenAIHub.ModalFooter)).getByTestId('dsh-icon-button'));
    expect((await screen.findByRole('complementary')).textContent).toContain(t('catalogResponseFailed', { name: 'Home' }));
    expect(within(next).getByText('Models: 4/13')).toBeTruthy();
});

it('distinguishes missing quota and exhausted quota and lets Home recover on retry', async () => {
    const panel = await openScene('Missing quota data');
    expect(within(panel).getByText(t('quotaNoData'))).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'OpenAI Hub settings: Home' }));
    expect(screen.getByText(t('resetDetailsUnavailable'))).toBeTruthy();
    expect(screen.getByText('Available reset credits: 2')).toBeTruthy();
    expect(screen.queryByText('Reset limit')).toBeNull();
    const refresh = within(screen.getByTestId(`${TestId.OpenAIHub.Usage}-openai-home`)).getByTestId('dsh-icon-button');
    fireEvent.click(refresh);
    expect(await screen.findByText(t('usageError'))).toBeTruthy();
    fireEvent.click(refresh);
    expect(await within(panel).findByText('82%')).toBeTruthy();
    expect(screen.getByText('Reset limit')).toBeTruthy();
    expect(screen.getByText('Available reset credits: 2')).toBeTruthy();
    expect(screen.queryByText(t('usageError'))).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
});

it('loads missing quota when auto-refresh is enabled and restores reset card details with a single window', async () => {
    await openScene('Missing quota data');
    fireEvent.click(screen.getByText('Home: show one limit'));
    const panel = await screen.findByTestId(home);
    fireEvent.click(within(panel).getByRole('switch'));
    expect(await within(panel).findByText('68%')).toBeTruthy();
    expect(within(panel).queryByText('82%')).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'OpenAI Hub settings: Home' }));
    expect(screen.getByText('Reset limit')).toBeTruthy();
    expect(screen.getByText('Available reset credits: 2')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
});

it('selects chat models across accounts and hides quota for an invalid route', async () => {
    await openScene('Hourly and daily limits');
    fireEvent.click(screen.getByText('Chat quota'));
    const dock = TestId.OpenAIHub.QuotaDock;
    expect((await screen.findByTestId(dock)).textContent).toBe('82%');
    chooseModel('Work / Astra');
    expect((await screen.findByTestId(dock)).textContent).toBe('10%');
    for (const label of ['Other provider', 'Stale model']) {
        chooseModel(label);
        expect(screen.queryByTestId(dock)).toBeNull();
        chooseModel('Work / Astra');
        expect(await screen.findByTestId(dock)).toBeTruthy();
    }
});

it('keeps the sample notification translated and available when opening account settings', async () => {
    render(<HubDemo />);
    const panel = await screen.findByTestId(home);
    fireEvent.click(screen.getByText('Показать уведомление'));
    expect(screen.getByRole('complementary').textContent).toContain(translateOpenAICodex('ru', 'catalogResponseFailed', { name: 'Home' }));
    fireEvent.click(screen.getByText('EN'));
    fireEvent.click(within(panel).getByRole('button', { name: 'OpenAI Hub settings: Home' }));
    expect(screen.getByRole('complementary').textContent).toContain(t('catalogResponseFailed', { name: 'Home' }));
    expect(within(screen.getByRole('dialog')).getByText(t('editModels'))).toBeTruthy();
});
