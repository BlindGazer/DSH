// @vitest-environment jsdom

import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { focusWhilePressed, mockNoticeOverlap } from '../../dsh-core/test/utils/tests/mocks/noticeOverlap.ts';
import settingsStyles from '../src/client/features/global-settings/settingsStyles.module.scss';
import { DEFAULT_GLOBAL_SETTINGS } from '../src/shared/constants/constants.ts';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';
import type { GlobalSettings } from '../src/shared/models/RouterModels.ts';

const transport = '../src/client/utils/api.ts';
const labels = locales.ru;
const container = document.createElement('div');
const queued = 'aside[data-queued="true"]';
const dismiss = `${queued} button:is([aria-label="Закрыть уведомление"], [aria-label="Dismiss notification"])`;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected request')));
    // При isolate: false другой тест мог загрузить RouterView с настоящим API.
    vi.resetModules();
    vi.doMock(transport, () => import('./src/data/api.ts'));
    document.body.append(container);
    root = createRoot(container);
});

afterEach(async () => {
    for (let i = 0; i < 3 && container.querySelector(queued); i++) {
        await act(async () => container.querySelector<HTMLButtonElement>(dismiss)?.click());
    }
    await act(async () => root.unmount());
    container.remove();
    history.replaceState(null, '', '/');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('lang');
    document.body.removeAttribute('data-ds-dark-theme');
    vi.restoreAllMocks();
    vi.doUnmock(transport);
    vi.resetModules();
    vi.unstubAllGlobals();
});

async function openDemo(query: string, dark = false) {
    history.replaceState(null, '', `/?${query}`);
    const { applyTheme } = await import('./src/options.ts');
    applyTheme(dark);
    const { DemoPage } = await import('./src/DemoPage.tsx');
    await act(async () => root.render(<DemoPage />));
    await act(async () => vi.dynamicImportSettled());
    expect(fetch).not.toHaveBeenCalled();
}

async function click(text: string) {
    const button = [...container.querySelectorAll('button')].find(node => node.textContent?.trim() === text);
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
    if (example === 'error') {
        expect(router?.textContent).toContain(labels.routerLoadFailed);
        await click('EN');
        expect(router?.textContent).toContain(locales.en.routerLoadFailed);
    }
    if (example === 'empty') expect(router?.textContent).toContain(labels.noPaths);
    expect(router?.textContent?.includes('src/ui/Dialog.tsx')).toBe(example === 'filled');
});

test('reloading the same example restores the initial working set', async () => {
    await openDemo('example=filled');
    await click(labels.release);
    expect(container.querySelector('main')?.textContent).toContain(labels.noPaths);
    await act(async () => root.unmount());
    vi.resetModules();
    vi.doMock(transport, () => import('./src/data/api.ts'));
    root = createRoot(container);
    await openDemo('example=filled');
    expect(container.querySelector('main')?.textContent).toContain('src/ui/Dialog.tsx');
});

const settingsAnchor = '#agents-router-global-settings';

async function openSettings(mode: string) {
    const selector = mode === 'router' ? `main .${settingsStyles.gear}` : '[data-slot="plugins.detail.actions"] button';
    const button = container.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error('Missing plugin settings action');
    expect(button.textContent).toBe('');
    expect(
        button.querySelector('svg[aria-hidden="true"][fill="none"][stroke="currentColor"][stroke-width="1.7"] path')?.getAttribute('d')
    ).toContain('M10 3l.5-2h3');
    expect(button.getAttribute('aria-label')).toBe(mode === 'router' ? labels.pluginSettings : labels.settingsAction);
    await act(async () => button.blur());
    await act(async () => button.focus());
    expect(button.closest('[data-theme]')?.textContent).toContain(mode === 'router' ? labels.pluginSettings : labels.settingsAction);
    await act(async () => button.click());
    return button;
}

function closeControl() {
    const close = container.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.ModalClose}"]`);
    if (!close) throw new Error('Missing dialog close control');
    return close;
}

test.each(['config', 'action', 'router'])('%s: slow settings load leaves the entry available and finishes in place', async mode => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
        await openDemo(`mode=${mode}&example=slow-load`);
        if (mode !== 'config') {
            const gear = await openSettings(mode);
            await pressEscape();
            expect(document.activeElement).toBe(gear);
            await openSettings(mode);
        }
        const editor = container.querySelector(settingsAnchor);
        expect(editor?.querySelector(`[data-testid="${TestId.Common.Loading}"]`)).toBeTruthy();
        if (mode === 'config') {
            await openSettings(mode);
            expect(document.activeElement === editor).toBe(true);
        }
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2000);
        });
        expect(settingsControls().card).toBe(editor);
        if (mode === 'config') expect(document.activeElement === settingsControls().theme).toBe(true);
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        expect(container.querySelector(queued)).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

test.each(['router', 'action'])('%s: close settings during loading and after a failed request', async mode => {
    await openDemo(`mode=${mode}`);
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
        load.mockImplementationOnce(
            signal =>
                new Promise((_, reject) => {
                    signal?.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true });
                })
        );
        await openSettings(mode);
        expect(container.querySelector(`${settingsAnchor} [data-testid="${TestId.Common.Loading}"]`)).toBeTruthy();
        await act(async () => closeControl().click());
        expect(container.querySelector(settingsAnchor)).toBeNull();
        expect(load.mock.calls[0]?.[0]?.aborted).toBe(true);
        expect(diagnostic).not.toHaveBeenCalled();

        load.mockRejectedValueOnce(new Error('Settings unavailable'));
        await openSettings(mode);
        expect(diagnostic).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(diagnostic.mock.calls)).not.toContain('Settings unavailable');
        expect(container.querySelector(settingsAnchor)?.textContent).toContain(labels.retry);
        expect(container.textContent).not.toContain('Settings unavailable');
        await act(async () => closeControl().click());
        expect(container.querySelector(settingsAnchor)).toBeNull();
    } finally {
        diagnostic.mockRestore();
        load.mockRestore();
    }
});

function settingsControls() {
    const card = container.querySelector(settingsAnchor);
    if (!card) throw new Error('Missing settings card');
    const [theme, polling] = card.querySelectorAll<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectTrigger}"]`);
    const logging = card.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.Switch}"]`);
    const submit = card.querySelector<HTMLButtonElement>('button[type=submit]');
    if (!theme || !polling || !logging || !submit) throw new Error('Missing settings controls');
    return { card, theme, polling, logging, submit };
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
        const publish = vi.spyOn(await import('@kalex/dsh-core'), 'publishNotification');
        await openDemo(`mode=${mode}&example=logging`, theme === 'dark');
        if (mode !== 'config') expect(container.querySelector(settingsAnchor)).toBeNull();
        const gear = mode === 'config' ? null : await openSettings(mode);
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
        expect(publish).not.toHaveBeenCalled();
        expect(container.querySelector(queued)).toBeNull();
        if (gear) {
            expect(container.querySelector(settingsAnchor)).toBeNull();
            expect(document.activeElement).toBe(gear);
            await openSettings(mode);
        } else {
            expect(settingsControls().card).toBe(card);
            expect(controls.submit.textContent).toBe(labels.settingsSaved);
        }
        const current = settingsControls();
        expect(current.theme.textContent).toBe(labels[theme]);
        expect(current.polling.textContent).toBe(`5 ${labels.seconds}`);
        expect(current.logging.dataset.checked).toBe('false');
        await act(async () => current.logging.click());
        expect(current.submit.textContent).toBe(labels.save);
        expect(current.logging.dataset.checked).toBe('true');
        await click(labels.resetDefaults);
        expect(current.theme.textContent).toBe(labels.autoTheme);
        expect(current.polling.textContent).toBe(`3 ${labels.seconds}`);
        expect(current.logging.dataset.checked).toBe('false');
        expect(publish).not.toHaveBeenCalled();
        if (mode !== 'config') {
            await act(async () => closeControl().click());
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

function pressEscape(target: Element | Document = document) {
    return act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
}

test('bundle gear focuses the existing draft, including all four polling choices, without another request', async () => {
    await openDemo('mode=config&width=360');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    const save = vi.spyOn(globalSettingsApi, 'save');
    try {
        const { card, polling, logging } = settingsControls();
        expect(card.textContent).toContain(labels.loggingHint);
        expect(card.textContent).toContain('~/.dsh/agents-router/global-settings.json');
        for (const seconds of [5, 10, 2, 3, 5]) {
            await selectByKeyboard(polling, 'ArrowDown');
            expect(polling.textContent).toBe(`${seconds} ${labels.seconds}`);
        }
        const loggingLabel = logging.labels?.[0];
        if (!loggingLabel) throw new Error('Missing logging label');
        expect(loggingLabel.textContent).toContain(labels.globalLogging);
        await act(async () => loggingLabel.click());
        await openSettings('config');
        expect(document.activeElement === settingsControls().theme).toBe(true);
        expect(container.querySelector('[data-slot="plugins.bundle.config"] h2')).toBeNull();
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        expect(container.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`)).toBeNull();
        expect(settingsControls().card).toBe(card);
        expect(logging.dataset.checked).toBe('true');
        await click(labels.resetDefaults);
        expect(save).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
        await click(labels.save);
        expect(save).toHaveBeenCalledExactlyOnceWith(DEFAULT_GLOBAL_SETTINGS, expect.any(AbortSignal));
    } finally {
        load.mockRestore();
        save.mockRestore();
    }
});

async function renderEntries(locale: 'en' | 'ru', page: boolean, router = true) {
    const { SettingsDemo } = await import('./src/SettingsDemo.tsx');
    const { RouterDemo } = await import('./src/RouterDemo.tsx');
    const { NotificationHost } = await import('@kalex/dsh-core');
    await act(async () => {
        root.render(
            <>
                {router && <RouterDemo locale={locale} />}
                {page && <SettingsDemo locale={locale} />}
                <NotificationHost locale={locale} />
            </>
        );
    });
}

test('the combined entries demo hands the same draft to either gear and back without a reload', async () => {
    await openDemo('mode=entries');
    const link = container.querySelector<HTMLAnchorElement>('a[href="#router-panel"]');
    expect(link?.textContent).toBe('К панели Router');
    expect(container.querySelector(`${link?.hash} .${settingsStyles.gear}`)).toBeTruthy();
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    try {
        await selectByKeyboard(settingsControls().polling, 'ArrowDown');
        for (const mode of ['config', 'router']) {
            const { theme } = settingsControls();
            const scroll = vi.fn();
            Object.assign(theme, { scrollIntoView: scroll, getBoundingClientRect: () => new DOMRect(20, -640, 300, 24) });
            await openSettings(mode);
            expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'center' });
            expect(document.activeElement === theme).toBe(true);
            await click('Скрыть форму');
            const gear = await openSettings(mode);
            expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
            expect(settingsControls().polling.textContent).toBe(`5 ${labels.seconds}`);
            expect(closeControl().disabled).toBe(false);
            await pressEscape();
            expect(document.activeElement).toBe(gear);
            await click('Показать форму');
            expect(settingsControls().polling.textContent).toBe(`5 ${labels.seconds}`);
        }
        expect(load).not.toHaveBeenCalled();
    } finally {
        load.mockRestore();
    }
});

test('three simultaneous entries reuse the page draft and the original Router poller across locale changes', async () => {
    history.replaceState(null, '', '/?mode=config');
    const visibility = '../src/client/features/router/hooks/useRouterVisibility.ts';
    vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
    const polling = await import('../src/client/features/router/services/routerPolling.ts');
    const start = vi.spyOn(polling, 'startRouterPolling');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    try {
        await renderEntries('ru', true);
        const { card, logging } = settingsControls();
        await act(async () => logging.click());
        await openSettings('router');
        await openSettings('config');
        await renderEntries('en', true);
        expect(document.activeElement === settingsControls().theme).toBe(true);
        expect(settingsControls().theme.textContent).toBe(locales.en.autoTheme);
        expect(settingsControls().card).toBe(card);
        expect(logging.dataset.checked).toBe('true');
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        expect(load).toHaveBeenCalledTimes(1);
        await click(locales.en.save);
        await renderEntries('ru', false);
        await openSettings('router');
        expect(settingsControls().logging.dataset.checked).toBe('true');
        await renderEntries('en', false);
        expect(closeControl().getAttribute('aria-label')).toBe(locales.en.close);
        await pressEscape();
        expect(load).toHaveBeenCalledTimes(2);
        expect(start).toHaveBeenCalledTimes(1);
        expect(fetch).not.toHaveBeenCalled();
    } finally {
        load.mockRestore();
        start.mockRestore();
        vi.doUnmock(visibility);
    }
});

test('saving an interval on the page replaces the active Router poller without overlap', async () => {
    history.replaceState(null, '', '/?mode=config');
    const visibility = '../src/client/features/router/hooks/useRouterVisibility.ts';
    vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
    const polling = await import('../src/client/features/router/services/routerPolling.ts');
    const { routerApi } = await import('../src/client/features/router/services/routerApi.ts');
    const loadState = vi.spyOn(routerApi, 'loadState');
    const start = polling.startRouterPolling;
    const timeline: string[] = [];
    const poll = vi.spyOn(polling, 'startRouterPolling').mockImplementation((reload, getInterval) => {
        const interval = getInterval();
        timeline.push(`start:${interval}`);
        const active = start(reload, getInterval);
        return {
            schedule: active.schedule,
            stop() {
                active.stop();
                timeline.push(`stop:${interval}`);
            }
        };
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
        await renderEntries('ru', true);
        await selectByKeyboard(settingsControls().polling, 'ArrowDown');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expect(loadState).toHaveBeenCalledTimes(2);
        expect(timeline).toEqual(['start:3000']);
        await click(labels.save);
        expect(timeline).toEqual(['start:3000', 'stop:3000', 'start:5000']);
        expect(loadState).toHaveBeenCalledTimes(3);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(4999);
        });
        expect(loadState).toHaveBeenCalledTimes(3);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1);
        });
        expect(loadState).toHaveBeenCalledTimes(4);
        await renderEntries('ru', true, false);
        expect(timeline.at(-1)).toBe('stop:5000');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10000);
        });
        expect(loadState).toHaveBeenCalledTimes(4);
    } finally {
        vi.useRealTimers();
        loadState.mockRestore();
        poll.mockRestore();
        vi.doUnmock(visibility);
    }
});

test.each(['save', 'close', 'unmount'])('late configuration waits for the active dialog to %s before loading', async exit => {
    history.replaceState(null, '', '/?mode=config');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    try {
        await renderEntries('ru', false);
        const gear = await openSettings('router');
        const { card, logging } = settingsControls();
        await act(async () => logging.click());
        await renderEntries('ru', true);
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        expect(settingsControls().card).toBe(card);
        expect(logging.dataset.checked).toBe('true');
        expect(load).toHaveBeenCalledTimes(1);
        if (exit === 'save') await click(labels.save);
        else if (exit === 'close') await pressEscape();
        else await renderEntries('ru', true, false);
        if (exit !== 'unmount') expect(document.activeElement).toBe(gear);
        expect(load).toHaveBeenCalledTimes(2);
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        expect(settingsControls().card.closest('[data-slot="plugins.bundle.config"]')).toBeTruthy();
        expect(settingsControls().logging.dataset.checked).toBe(String(exit === 'save'));
    } finally {
        load.mockRestore();
    }
});

test.each(['hidden', 'inert'])('%s configuration lends its live draft to the dialog and gets it back on Escape', async attribute => {
    history.replaceState(null, '', '/?mode=config');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    const save = vi.spyOn(globalSettingsApi, 'save');
    try {
        await renderEntries('ru', true);
        const page = container.querySelector('[data-slot="plugins.bundle.config"]');
        if (!page) throw new Error('Missing configuration slot');
        await selectByKeyboard(settingsControls().polling, 'ArrowDown');
        page.setAttribute(attribute, '');
        const gear = await openSettings('router');
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        const dialog = settingsControls();
        expect(dialog.card.closest(`[data-testid="${TestId.Common.ModalCard}"]`)).toBeTruthy();
        expect(dialog.polling.textContent).toBe(`5 ${labels.seconds}`);
        await act(async () => dialog.logging.click());
        await pressEscape();
        expect(document.activeElement).toBe(gear);
        page.removeAttribute(attribute);
        const returned = settingsControls();
        expect(page.contains(returned.card)).toBe(true);
        expect(returned.polling.textContent).toBe(`5 ${labels.seconds}`);
        expect(returned.logging.dataset.checked).toBe('true');
        expect(load).toHaveBeenCalledTimes(1);
        expect(save).not.toHaveBeenCalled();
    } finally {
        load.mockRestore();
        save.mockRestore();
    }
});

test.each(['config', 'router'])('%s: reopening a saved page in a dialog waits for a new successful write', async mode => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
        const publish = vi.spyOn(await import('@kalex/dsh-core'), 'publishNotification');
        await openDemo('mode=entries&example=saving');
        const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
        const load = vi.spyOn(globalSettingsApi, 'load');
        const save = vi.spyOn(globalSettingsApi, 'save');
        await selectByKeyboard(settingsControls().polling, 'ArrowDown');
        await click(labels.save);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2000);
        });
        expect(settingsControls().submit.textContent).toBe(labels.settingsSaved);

        await click('Скрыть форму');
        const gear = await openSettings(mode);
        const { submit, polling } = settingsControls();
        expect(closeControl().disabled).toBe(false);
        expect(submit.textContent).toBe(labels.save);
        expect(polling.textContent).toBe(`5 ${labels.seconds}`);
        await click(labels.save);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1999);
        });
        expect(closeControl().disabled).toBe(true);
        expect(submit.textContent).toBe(labels.saving);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1);
        });
        expect(container.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`)).toBeNull();
        expect(document.activeElement).toBe(gear);
        await click('Показать форму');
        expect(settingsControls().submit.textContent).toBe(labels.settingsSaved);
        expect(settingsControls().polling.textContent).toBe(`5 ${labels.seconds}`);
        await click(labels.resetDefaults);
        expect(settingsControls().submit.textContent).toBe(labels.save);
        expect(load).not.toHaveBeenCalled();
        expect(save).toHaveBeenCalledTimes(2);
        expect(publish).not.toHaveBeenCalled();
    } finally {
        vi.useRealTimers();
    }
});

test.each(['config', 'router'])('%s gear waits for an active page save without taking focus back from the user', async mode => {
    await openDemo('mode=entries');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const pending = Promise.withResolvers<{ settings: GlobalSettings }>();
    const save = vi.spyOn(globalSettingsApi, 'save').mockReturnValueOnce(pending.promise);
    const { card, theme } = settingsControls();
    await click(labels.save);
    const gear = await openSettings(mode);
    expect(document.activeElement === card).toBe(true);
    expect(container.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`)).toBeNull();
    if (mode === 'router') await act(() => gear.focus());
    await act(async () => pending.resolve({ settings: DEFAULT_GLOBAL_SETTINGS }));
    expect(document.activeElement === (mode === 'router' ? gear : theme)).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(container.querySelector(queued)).toBeNull();
});

test.each(['success', 'failure'])('an in-flight page save survives a handoff to the dialog: %s', async result => {
    history.replaceState(null, '', '/?mode=config');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const load = vi.spyOn(globalSettingsApi, 'load');
    const pending = Promise.withResolvers<{ settings: GlobalSettings }>();
    const save = vi.spyOn(globalSettingsApi, 'save').mockReturnValueOnce(pending.promise);
    try {
        await renderEntries('ru', true);
        const page = container.querySelector('[data-slot="plugins.bundle.config"]');
        if (!page) throw new Error('Missing configuration slot');
        await selectByKeyboard(settingsControls().polling, 'ArrowDown');
        await click(labels.save);
        const signal = save.mock.calls[0]?.[1];
        page.setAttribute('inert', '');
        const gear = await openSettings('router');
        expect(signal?.aborted).toBe(false);
        expect(settingsControls().polling.disabled).toBe(true);
        expect(closeControl().disabled).toBe(true);
        await pressEscape();
        expect(container.querySelectorAll(settingsAnchor)).toHaveLength(1);
        await act(async () => {
            if (result === 'success') pending.resolve({ settings: { ...DEFAULT_GLOBAL_SETTINGS, pollingIntervalMs: 5000 } });
            else pending.reject(new Error('synthetic-private-fragment'));
        });
        if (result === 'failure') {
            expect(closeControl().disabled).toBe(false);
            expect(settingsControls().polling.textContent).toBe(`5 ${labels.seconds}`);
            await pressEscape();
        }
        expect(container.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`)).toBeNull();
        expect(document.activeElement).toBe(gear);
        page.removeAttribute('inert');
        expect(settingsControls().polling.textContent).toBe(`5 ${labels.seconds}`);
        expect(settingsControls().polling.disabled).toBe(false);
        expect(settingsControls().submit.textContent).toBe(result === 'success' ? labels.settingsSaved : labels.save);
        if (result === 'success') expect(container.querySelector(queued)).toBeNull();
        else expect(container.querySelector(queued)?.textContent).toContain(labels.settingsSaveFailed);
        expect(container.textContent).not.toContain('synthetic-private-fragment');
        expect(settingsControls().card.textContent).not.toContain(labels.settingsSaveFailed);
        expect(signal?.aborted).toBe(false);
        expect(load).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenCalledTimes(1);
    } finally {
        load.mockRestore();
        save.mockRestore();
    }
});

test('separate slot roots share a pending load when the page is hidden and the dialog opener unmounts', async () => {
    history.replaceState(null, '', '/?mode=config');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const { SettingsDemo } = await import('./src/SettingsDemo.tsx');
    const { RouterDemo } = await import('./src/RouterDemo.tsx');
    const page = document.createElement('div');
    document.body.append(page);
    const pageRoot = createRoot(page);
    const pending = Promise.withResolvers<{ settings: GlobalSettings }>();
    const load = vi.spyOn(globalSettingsApi, 'load').mockReturnValueOnce(pending.promise);
    try {
        await act(async () => pageRoot.render(<SettingsDemo locale="ru" />));
        page.hidden = true;
        await act(async () => root.render(<RouterDemo locale="ru" />));
        await openSettings('router');
        expect(container.querySelector(`${settingsAnchor} [data-testid="${TestId.Common.Loading}"]`)).toBeTruthy();
        expect(page.querySelector(settingsAnchor)).toBeNull();
        await act(async () => root.render(null));
        page.hidden = false;
        expect(load.mock.calls[0]?.[0]?.aborted).toBe(false);
        await act(async () => pending.resolve({ settings: { ...DEFAULT_GLOBAL_SETTINGS, pollingIntervalMs: 10000 } }));
        expect(page.querySelector(settingsAnchor)?.textContent).toContain(`10 ${labels.seconds}`);
        expect(load).toHaveBeenCalledTimes(1);
    } finally {
        await act(async () => pageRoot.unmount());
        page.remove();
        load.mockRestore();
    }
});

test('closing a standalone dialog discards its private draft', async () => {
    await openDemo('mode=action');
    expect(container.textContent).toContain('Плагины / Установленные');
    await openSettings('action');
    await selectByKeyboard(settingsControls().polling, 'ArrowDown');
    await pressEscape();
    await openSettings('action');
    expect(settingsControls().polling.textContent).toBe(`3 ${labels.seconds}`);
});

test.each(['page', 'dialog'])('disabling logging from the %s clears the active audit without reverting project edits', async entry => {
    history.replaceState(null, '', '/?mode=config&example=logging');
    await renderEntries('ru', entry === 'page');
    await click(labels.auditProject);
    const log = container.querySelector('main pre');
    expect(log?.textContent).toContain('workset.add');
    const input = container.querySelector<HTMLInputElement>('main form input');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!input || !setValue) throw new Error('Missing project settings input');
    await act(async () => {
        setValue.call(input, 'draft-instructions');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    if (entry === 'dialog') await openSettings('router');
    await act(async () => settingsControls().logging.click());
    expect(log?.textContent).toContain('workset.add');
    await click(labels.save);
    if (entry === 'dialog') expect(container.querySelector(settingsAnchor)).toBeNull();
    expect(log?.textContent).toBe(labels.emptyLog);
    const copy = [...container.querySelectorAll<HTMLButtonElement>('main button')].find(button => button.textContent === labels.copyLog);
    expect(copy?.disabled).toBe(true);
    expect(input.value).toBe('draft-instructions');
    const { request } = await import('./src/data/api.ts');
    expect(await request('/audit?sessionId=demo')).toEqual({ text: '' });
});

test('a late audit response cannot put deleted entries back after a global save', async () => {
    await openDemo('mode=router&example=logging');
    const { routerApi } = await import('../src/client/features/router/services/routerApi.ts');
    const pending = Promise.withResolvers<{ text: string }>();
    const audit = vi.spyOn(routerApi, 'loadAudit').mockReturnValueOnce(pending.promise);
    try {
        await click(labels.auditProject);
        await openSettings('router');
        await act(async () => settingsControls().logging.click());
        await click(labels.save);
        expect(audit.mock.calls[0]?.[1]?.aborted).toBe(true);
        await act(async () => pending.resolve({ text: 'stale audit' }));
        expect(container.querySelector(settingsAnchor)).toBeNull();
        expect(container.querySelector('main pre')?.textContent).toBe(labels.emptyLog);
        await openSettings('router');
        await act(async () => settingsControls().logging.click());
        await click(labels.save);
        expect(container.querySelector(settingsAnchor)).toBeNull();
        expect(audit).toHaveBeenCalledTimes(2);
        expect(container.querySelector('main pre')?.textContent).toBe(labels.emptyLog);
    } finally {
        audit.mockRestore();
    }
});

test.each(['router', 'action'])('%s: Escape closes the select before the dialog and restores the gear focus', async mode => {
    await openDemo(`mode=${mode}`);
    const gear = await openSettings(mode);
    expect(document.activeElement).toBe(container.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`));
    const { theme } = settingsControls();
    theme.focus();
    await act(async () => theme.click());
    expect(container.querySelector(`[data-testid="${TestId.Common.SelectMenu}"]`)).toBeTruthy();
    await pressEscape(theme);
    expect(container.querySelector(`[data-testid="${TestId.Common.SelectMenu}"]`)).toBeNull();
    expect(document.activeElement).toBe(theme);
    await pressEscape(theme);
    expect(container.querySelector(settingsAnchor)).toBeNull();
    expect(document.activeElement).toBe(gear);
});

test.each(['config', 'action', 'router'])(
    '%s: retry a failed load in the same editor, without leaking raw errors into notifications',
    async mode => {
        const publish = vi.spyOn(await import('@kalex/dsh-core'), 'publishNotification');
        await openDemo(`mode=${mode}&example=load-error`);
        if (mode !== 'config') await openSettings(mode);
        const card = container.querySelector(settingsAnchor);
        expect(card?.textContent).toContain(labels.retry);
        expect(card?.textContent).not.toContain('HTTP 503');
        expect(container.querySelector(queued)?.textContent).toContain(labels.settingsLoadFailed);
        expect(container.querySelector(queued)?.textContent).not.toContain('HTTP 503');
        if (mode === 'config') await openSettings(mode);
        else await act(async () => card?.querySelector('button')?.focus());
        expect(document.activeElement === card?.querySelector('button')).toBe(true);
        await click(labels.retry);
        expect(document.activeElement).toBe(settingsControls().theme);
        expect(settingsControls().card).toBe(card);
        expect(card?.textContent).not.toContain('HTTP 503');
        expect(container.querySelectorAll(queued)).toHaveLength(1);
        expect(publish).toHaveBeenCalledTimes(1);
        const [notice] = publish.mock.calls[0] ?? [];
        expect(notice).toMatchObject({ source: 'Agents Router', severity: 'error' });
        expect(notice).not.toHaveProperty('title');
        expect(labels.settingsLoadFailed).toMatch(/загрузить настройки.*Повторите/);
    }
);

test('the page scrolls only fields covered by the notification into view, without dismissing it', async () => {
    await openDemo('mode=config&example=incomplete&width=360');
    await click(labels.retry);
    const { theme, polling, logging } = settingsControls();
    const notice = container.querySelector(queued);
    expect(notice?.textContent).toContain(labels.settingsLoadFailed);
    expect(document.activeElement).toBe(theme);
    expect(logging.dataset.checked).toBe('true');
    if (!notice) throw new Error('Missing load failure');
    const scroll = mockNoticeOverlap(notice, polling);
    logging.scrollIntoView = scroll;
    polling.focus();
    expect(scroll).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ block: 'center' }));
    logging.focus();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(container.querySelector(queued)).toBe(notice);
});

test('a partially covered Save stays under the pointer until one retry reaches the editor', async () => {
    await openDemo('mode=config&example=save-error');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const { card, logging } = settingsControls();
    await act(async () => logging.click());
    await click(labels.save);
    const notice = container.querySelector(queued);
    const save = card.querySelector<HTMLButtonElement>('button[type=submit]');
    if (!notice || !save) throw new Error('Missing failed save');
    expect(notice.textContent).toContain(labels.settingsSaveFailed);
    logging.focus();
    const scroll = mockNoticeOverlap(notice, save);
    const retry = vi.spyOn(globalSettingsApi, 'save');
    try {
        act(() => focusWhilePressed(save));
        expect(scroll).not.toHaveBeenCalled();
        await act(async () => save.click());
        expect(scroll).toHaveBeenCalledTimes(1);
        expect(retry).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(save);
    } finally {
        retry.mockRestore();
    }
});

test('incomplete HTTP 200 replies allow retry without losing edits or notifying open panels of a save', async () => {
    vi.doUnmock(transport);
    history.replaceState(null, '', '/?mode=config');
    const settings = { ...DEFAULT_GLOBAL_SETTINGS, globalLogging: true };
    const draft = { ...settings, pollingIntervalMs: 5000 };
    const send = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ settings: { theme: 'auto', pollingIntervalMs: 3000 }, error: 'private-fragment' }))
        .mockResolvedValueOnce(Response.json({ settings }))
        .mockResolvedValueOnce(Response.json({ ok: true, error: 'private-fragment' }))
        .mockResolvedValueOnce(Response.json({ ok: true, settings: draft }));
    vi.stubGlobal('fetch', send);
    const { onGlobalSettingsSaved } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const saved = vi.fn();
    const unsubscribe = onGlobalSettingsSaved(saved);
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
    async function checkError(message: string, operation: 'load' | 'save') {
        expect(diagnostic).toHaveBeenCalledExactlyOnceWith('Agents Router global settings request failed', {
            event: 'global_settings',
            operation,
            errorCode: 'request_failed'
        });
        diagnostic.mockClear();
        expect(container.querySelector(queued)?.textContent).toContain(message);
        expect(container.textContent).not.toContain('private-fragment');
        expect(saved).not.toHaveBeenCalled();
        await act(async () => container.querySelector<HTMLButtonElement>(dismiss)?.click());
        expect(container.querySelector(queued)).toBeNull();
    }
    try {
        await renderEntries('ru', true, false);
        await checkError(labels.settingsLoadFailed, 'load');
        await click(labels.retry);
        expect(diagnostic).not.toHaveBeenCalled();
        expect(settingsControls().logging.dataset.checked).toBe('true');
        await selectByKeyboard(settingsControls().polling, 'ArrowDown');
        await click(labels.save);
        await checkError(labels.settingsSaveFailed, 'save');
        expect(settingsControls().polling.textContent).toBe(`5 ${labels.seconds}`);
        expect(settingsControls().logging.dataset.checked).toBe('true');
        await click(labels.save);
        expect(saved).toHaveBeenCalledExactlyOnceWith(draft);
        expect(diagnostic).not.toHaveBeenCalled();
        expect(container.querySelector(queued)).toBeNull();
        expect(send).toHaveBeenCalledTimes(4);
        expect(send.mock.calls[3]?.[1]?.body).toBe(JSON.stringify({ settings: draft }));
    } finally {
        diagnostic.mockRestore();
        unsubscribe();
    }
});

test.each(['config', 'action', 'router'])('%s: save failure retains edits and a successful retry does not publish again', async mode => {
    const publish = vi.spyOn(await import('@kalex/dsh-core'), 'publishNotification');
    await openDemo(`mode=${mode}&example=save-error`);
    const gear = mode === 'config' ? null : await openSettings(mode);
    const { card, polling, logging, submit } = settingsControls();
    await selectByKeyboard(polling, 'ArrowDown');
    await act(async () => logging.click());
    await click(labels.save);
    expect(publish).toHaveBeenCalledTimes(1);
    const [notice] = publish.mock.calls[0] ?? [];
    expect(notice).toMatchObject({ source: 'Agents Router', severity: 'error' });
    expect(notice).not.toHaveProperty('title');
    expect(labels.settingsSaveFailed).toMatch(/сохранить настройки.*повторите/);
    expect(container.querySelector(queued)?.textContent).toContain(labels.settingsSaveFailed);
    expect(settingsControls().card).toBe(card);
    expect(submit.textContent).toBe(labels.save);
    expect(polling.textContent).toBe(`5 ${labels.seconds}`);
    expect(logging.dataset.checked).toBe('true');
    await act(async () => container.querySelector<HTMLButtonElement>(dismiss)?.click());
    await click(labels.save);
    if (gear) {
        expect(container.querySelector(settingsAnchor)).toBeNull();
        expect(document.activeElement).toBe(gear);
    } else expect(submit.textContent).toBe(labels.settingsSaved);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(container.querySelector(queued)).toBeNull();
});

test('save error, language, theme and width changes preserve edits and translate the active notification', async () => {
    await openDemo('mode=config&example=save-error&lang=en');
    const { card, logging, polling } = settingsControls();
    expect(card.textContent).toContain(locales.en.loggingHint);
    await selectByKeyboard(polling, 'ArrowUp');
    await act(async () => logging.click());
    await click(locales.en.save);
    expect(card.textContent).not.toContain(locales.en.settingsSaveFailed);
    expect(container.querySelector(queued)?.textContent).toContain(locales.en.settingsSaveFailed);
    expect(locales.en.settingsSaveFailed).toMatch(/save settings.*try again/);
    await click('RU');
    await click('360 px');
    await click('Темная тема');
    expect(settingsControls().card).toBe(card);
    expect(card.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
    expect(card.closest('[data-narrow="true"]')).toBeTruthy();
    expect(card.textContent).not.toContain(labels.settingsSaveFailed);
    expect(container.querySelector(queued)?.textContent).toContain(labels.settingsSaveFailed);
    expect(logging.dataset.checked).toBe('true');
    expect(polling.textContent).toBe(`2 ${labels.seconds}`);
    await click(labels.save);
    expect(card.textContent).not.toContain(labels.settingsSaveFailed);
    expect(container.querySelector(queued)?.textContent).toContain(labels.settingsSaveFailed);
    await act(async () => container.querySelector<HTMLButtonElement>(dismiss)?.click());
    expect(container.querySelector(queued)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
});

test('saving blocks another submit, edits, reset, Escape and closing until the server responds', async () => {
    await openDemo('mode=action');
    const { globalSettingsApi } = await import('../src/client/features/global-settings/globalSettingsApi.ts');
    const pending = Promise.withResolvers<{ settings: GlobalSettings }>();
    const save = vi.spyOn(globalSettingsApi, 'save').mockReturnValueOnce(pending.promise);
    try {
        const gear = await openSettings('action');
        const { card, logging, submit } = settingsControls();
        await act(async () => logging.click());
        await act(async () => submit.focus());
        await click(labels.save);
        await act(async () => submit.blur());
        expect(submit.textContent).toBe(labels.saving);
        expect(card.querySelectorAll('form button:disabled')).toHaveLength(5);
        expect(closeControl().disabled).toBe(true);
        await act(async () => {
            card.querySelector('form')?.requestSubmit();
            closeControl().click();
        });
        await pressEscape();
        expect(save).toHaveBeenCalledTimes(1);
        expect(settingsControls().card).toBe(card);
        await act(async () => pending.resolve({ settings: { ...DEFAULT_GLOBAL_SETTINGS, globalLogging: true } }));
        expect(container.querySelector(settingsAnchor)).toBeNull();
        expect(document.activeElement).toBe(gear);
        expect(container.querySelector(queued)).toBeNull();
    } finally {
        save.mockRestore();
    }
});
