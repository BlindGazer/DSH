// @vitest-environment jsdom

import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';

const transport = '../src/client/utils/api.ts';
const labels = locales.ru;
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected request')));
    // При isolate: false другой тест мог загрузить RouterView с настоящим API.
    vi.resetModules();
    vi.doMock(transport, () => import('../demo/src/data/api.ts'));
    document.body.append(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    history.replaceState(null, '', '/');
    document.documentElement.removeAttribute('data-theme');
    document.body.removeAttribute('data-ds-dark-theme');
    vi.doUnmock(transport);
    vi.resetModules();
    vi.unstubAllGlobals();
});

async function openDemo(query: string, dark = false) {
    history.replaceState(null, '', `/?${query}`);
    const { applyTheme } = await import('../demo/src/options.ts');
    applyTheme(dark);
    const { DemoPage } = await import('../demo/src/DemoPage.tsx');
    await act(async () => root.render(<DemoPage />));
    await act(async () => vi.dynamicImportSettled());
    expect(fetch).not.toHaveBeenCalled();
}

async function click(text: string) {
    const button = [...container.querySelectorAll('button')].find(node => node.textContent?.includes(text));
    if (!button) throw new Error(`Missing button: ${text}`);
    await act(async () => button.click());
}

test.each(['core', 'combined'])('Core controls in %s share the page but not the Router root', async mode => {
    await openDemo(`mode=${mode}`);
    const control = container.querySelector('[aria-label="Контроль Core"]');
    expect(control?.querySelector(`[data-testid="${TestId.Common.TabsList}"]`)).toBeTruthy();
    await click('История');
    expect(control?.textContent).toContain('10:15');
    await click('Диалог Core');
    const dialog = control?.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`);
    expect(dialog?.querySelector('input')?.value).toBe('Atlas');
    expect(dialog?.querySelector(`[data-testid="${TestId.Common.Switch}"]`)).toBeTruthy();
    const router = container.querySelector('main');
    if (mode === 'core') {
        expect(router).toBeNull();
        expect(container.querySelector('style')).toBeNull();
    } else {
        expect(router?.textContent).toContain(labels.contextStructure);
        expect(router?.ownerDocument).toBe(dialog?.ownerDocument);
        expect(router?.contains(control)).toBe(false);
    }
    await click('Готово');
    expect(control?.querySelector('#workspace-name')).toBeNull();
});

test.each(['light', 'dark'])('memory budget hint opens on hover and keyboard focus in %s mode', async theme => {
    await openDemo('mode=router', theme === 'dark');
    const router = container.querySelector('main');
    const card = [...container.querySelectorAll('main article')].find(node => node.textContent?.includes(labels.memoryBudget));
    const info = card?.querySelector('button');
    if (!info) throw new Error('Missing memory budget hint button');
    expect(info.querySelector('svg')).toBeTruthy();
    expect(card?.textContent).not.toContain('?');
    expect(router?.dataset.theme).toBe(theme);
    expect(router?.textContent).not.toContain(labels.memoryBudgetHint);
    await act(async () => info.focus());
    expect(document.activeElement).toBe(info);
    expect(router?.textContent).toContain(labels.memoryBudgetHint);
    await act(async () => info.blur());
    expect(router?.textContent).not.toContain(labels.memoryBudgetHint);
    await act(async () => {
        info.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    });
    expect(router?.textContent).toContain(labels.memoryBudgetHint);
    await act(async () => {
        info.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
    });
    expect(router?.textContent).not.toContain(labels.memoryBudgetHint);
});

test('theme changes in place without replacing the long example or its metrics', async () => {
    await openDemo('example=long');
    const router = container.querySelector('main');
    const text = router?.textContent;
    expect(text).toContain('accessibility/navigation/'.repeat(5));
    expect(router?.dataset.theme).toBe('light');
    await click('Темная тема');
    expect(router?.dataset.theme).toBe('dark');
    expect(document.body.hasAttribute('data-ds-dark-theme')).toBe(true);
    expect(container.querySelector('main')).toBe(router);
    expect(router?.textContent).toBe(text);
    expect(location.search).toContain('example=long');
});

test.each(['loading', 'error', 'empty', 'filled'])('fresh document selects the %s example', async example => {
    await openDemo(`example=${example}`);
    const router = container.querySelector('main');
    if (example === 'loading') expect(router?.querySelector(`[data-testid="${TestId.Common.Loading}"]`)).toBeTruthy();
    if (example === 'error') expect(router?.textContent).toContain('Не удалось получить данные');
    if (example === 'empty') expect(router?.textContent).toContain(labels.noPaths);
    expect(router?.textContent?.includes('src/ui/Dialog.tsx')).toBe(example === 'filled');
});

test('reloading the same example restores the initial working set', async () => {
    await openDemo('example=filled');
    await click(labels.release);
    expect(container.querySelector('main')?.textContent).toContain(labels.noPaths);
    await act(async () => root.unmount());
    vi.resetModules();
    vi.doMock(transport, () => import('../demo/src/data/api.ts'));
    root = createRoot(container);
    await openDemo('example=filled');
    expect(container.querySelector('main')?.textContent).toContain('src/ui/Dialog.tsx');
});

const settingsAnchor = '#agents-router-global-settings';

async function openSettings(mode: string) {
    if (mode === 'router') return click(labels.pluginSettings);
    const button = container.querySelector<HTMLButtonElement>('[data-slot="plugins.detail.actions"] button');
    if (!button) throw new Error('Missing plugin settings action');
    expect(button.textContent).toBe('');
    expect(button.querySelector('svg')).toBeTruthy();
    await act(async () => button.focus());
    expect(button.closest('[data-theme]')?.textContent).toContain(labels.settingsAction);
    await act(async () => {
        button.click();
        button.blur();
    });
}

test.each(['router', 'action'])('%s: close settings during loading and after a failed request', async mode => {
    await openDemo(`mode=${mode}`);
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    try {
        load.mockImplementationOnce(
            signal =>
                new Promise((_, reject) => {
                    signal?.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true });
                })
        );
        await openSettings(mode);
        expect(container.querySelector(`${settingsAnchor} [data-testid="${TestId.Common.Loading}"]`)).toBeTruthy();
        await click(labels.close);
        expect(container.querySelector(settingsAnchor)).toBeNull();
        expect(load.mock.calls[0]?.[0]?.aborted).toBe(true);

        load.mockRejectedValueOnce(new Error('Settings unavailable'));
        await openSettings(mode);
        expect(container.querySelector(settingsAnchor)?.textContent).toContain('Settings unavailable');
        await click(labels.close);
        expect(container.querySelector(settingsAnchor)).toBeNull();
    } finally {
        load.mockRestore();
    }
});

function settingsControls() {
    const card = container.querySelector(settingsAnchor);
    if (!card) throw new Error('Missing settings card');
    const [theme, polling] = card.querySelectorAll<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectTrigger}"]`);
    const logging = card.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.Switch}"]`);
    if (!theme || !polling || !logging) throw new Error('Missing settings controls');
    return { card, theme, polling, logging };
}

async function selectByKeyboard(trigger: HTMLButtonElement, direction: 'ArrowDown' | 'ArrowUp') {
    // Core открывает меню за пределами карточки, но в той же области темы.
    const themeRoot = trigger.closest('[data-theme]');
    if (!themeRoot) throw new Error('Missing settings theme root');
    const menu = `[data-testid="${TestId.Common.SelectMenu}"]`;
    const press = (key: string) =>
        act(async () => {
            trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        });
    trigger.focus();
    await press('Enter');
    expect(themeRoot.querySelector(menu)).toBeTruthy();
    await press(direction);
    await press('Enter');
    expect(themeRoot.querySelector(menu)).toBeNull();
    expect(document.activeElement).toBe(trigger);
}

describe.each(['light', 'dark'] as const)('settings integration in %s mode', theme => {
    test.each(['config', 'action', 'router'])('%s: edit, save and reset the draft', async mode => {
        await openDemo(`mode=${mode}`, theme === 'dark');
        if (mode !== 'config') {
            expect(container.querySelector(settingsAnchor)).toBeNull();
            await openSettings(mode);
        }
        const controls = settingsControls();
        const { card, polling, logging } = controls;
        expect(card.closest('[data-slot] [data-theme]')?.getAttribute('data-theme')).toBe(theme);
        expect(card.textContent).toContain(labels.theme);
        if (mode !== 'router') {
            expect(container.querySelector('main')).toBeNull();
            expect(card.ownerDocument).toBe(container.querySelector('[aria-label="Контроль Core"]')?.ownerDocument);
        }

        await selectByKeyboard(controls.theme, theme === 'dark' ? 'ArrowDown' : 'ArrowUp');
        await selectByKeyboard(polling, 'ArrowDown');
        expect(controls.theme.textContent).toBe(labels[theme]);
        expect(polling.textContent).toBe(`5 ${labels.seconds}`);
        expect(logging.dataset.checked).toBe('true');
        logging.focus();
        await act(async () => logging.click());
        expect(document.activeElement).toBe(logging);
        expect(logging.dataset.checked).toBe('false');
        await click(labels.save);
        expect(card.textContent).toContain(labels.saved);

        await act(async () => logging.click());
        expect(logging.dataset.checked).toBe('true');
        await click(labels.resetDefaults);
        expect(controls.theme.textContent).toBe(labels.autoTheme);
        expect(polling.textContent).toBe(`3 ${labels.seconds}`);
        expect(logging.dataset.checked).toBe('false');
        expect(card.textContent).not.toContain(labels.saved);
        if (mode !== 'config') {
            await click(labels.close);
            expect(container.querySelector(settingsAnchor)).toBeNull();
            await openSettings(mode);
            const saved = settingsControls();
            expect(saved.theme.textContent).toBe(labels[theme]);
            expect(saved.polling.textContent).toBe(`5 ${labels.seconds}`);
            expect(saved.logging.dataset.checked).toBe('false');
        }
        expect(fetch).not.toHaveBeenCalled();
    });
});
