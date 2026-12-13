// @vitest-environment jsdom

import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';

const transport = '../src/client/utils/api.ts';
const labels = locales.ru;
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected request')));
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

async function openDemo(query: string) {
    history.replaceState(null, '', `/?${query}`);
    const { applyTheme } = await import('../demo/src/options.ts');
    applyTheme(false);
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

test.each(['config', 'action'])('standalone settings: %s', async mode => {
    await openDemo(`mode=${mode}`);
    expect(container.querySelector('main')).toBeNull();
    if (mode === 'action') await click(labels.settingsAction);
    const card = container.querySelector('#agents-router-global-settings');
    expect(card?.textContent).toContain(labels.theme);
    expect(card?.ownerDocument).toBe(container.querySelector('[aria-label="Контроль Core"]')?.ownerDocument);
});
