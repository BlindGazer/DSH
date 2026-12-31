// @vitest-environment jsdom
import * as core from '@kalex/dsh-core';
import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { loggerDictionaries } from '../src/shared/constants/localizations/logger.ts';
import { dismissNotifications } from '../test/dismissNotifications.ts';
import { demoLabels } from './src/constants/localizations/demo.ts';
import { LoggerDemo } from './src/LoggerDemo.tsx';
import type { Scenario } from './src/remote.ts';

let root: Root;
const modalSelector = `[data-testid="${TestId.Common.ModalCard}"]`;
const directorySelector = 'form > div > section input[type="text"]';

function element(selector: string): HTMLElement {
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) throw new Error(`Missing control ${selector}`);
    return target;
}

function button(text: string): HTMLButtonElement {
    const target = [...document.querySelectorAll('button')].find(
        row => row.textContent === text || row.getAttribute('aria-label') === text
    );
    if (!target) throw new Error(`Missing button ${text}`);
    return target;
}

function input(selector: string, value: string): void {
    const target = element(selector);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
        setter?.call(target, value);
        target.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

function press(target: HTMLElement, key: string): void {
    act(() => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
}

function expand() {
    act(() => element('form article button[aria-label]:not([role])').click());
}

function choose(value: Scenario) {
    const control = element('#logger-scenario');
    act(() => control.click());
    const option = [...document.querySelectorAll<HTMLElement>(`[data-testid="${TestId.Common.SelectOption}"]`)].find(
        row => row.textContent === demoLabels.ru[value]
    );
    if (!option) throw new Error(`Missing scenario ${value}`);
    act(() => option.click());
    expect(control.textContent).toContain(demoLabels.ru[value]);
}

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<DemoShell title="Logger">{props => <LoggerDemo {...props} />}</DemoShell>));
});

afterEach(() => {
    dismissNotifications();
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('Logger demo (real page with in-memory data)', () => {
    it('reopens the long-name example in place without losing the selected language, width or theme', async () => {
        act(() => button('360 px').click());
        act(() => button('Светлая тема').click());
        act(() => button('EN').click());
        input('form input[type="number"]', '25');
        act(() => element('summary').click());
        await act(async () => button('Long plugin name').click());
        expect(element('main').dataset.width).toBe('360');
        expect(element('main').dataset.theme).toBe('light');
        expect(document.querySelectorAll('form')).toHaveLength(1);
        expect(button('Save').disabled).toBe(true);
        input('form input[id^="search-"]', 'connected-');
        expect(document.querySelectorAll('form article')).toHaveLength(1);
        const name = element('article h3 code').textContent;
        expect(name).toMatch(/^@example\/.{100,}/);
        act(() => button(`Configure ${name}`).click());
        expect(document.querySelectorAll('article details')).toHaveLength(2);
        await act(async () => button('Default data').click());
        expect(document.querySelectorAll('form article')).toHaveLength(4);
        expect(element('form').textContent).not.toContain(name);
    });

    it('previews a rooted path on the network share and keeps it after returning', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        act(() => element('summary').click());
        await act(async () => button('Сетевой рабочий каталог').click());
        expect(element('form').textContent).toContain('\\\\server\\share\\profile\\dsh-logger');
        input(directorySelector, '/old/../logs');
        await act(async () => button('Сохранить').click());
        expect(element(modalSelector).textContent).toContain('\\\\server\\share\\logs');
        await act(async () => button('Сменить').click());
        act(() => button('Другой плагин').click());
        await act(async () => button('Вернуться в Logger').click());
        expect(element('form').textContent).toContain('\\\\server\\share\\logs');
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('/old/../logs');
        expect(button('Сохранить').disabled).toBe(true);
        expect(publish).not.toHaveBeenCalled();
    });

    it('offers retry after failed initial loading and ignores a previous slow opening', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        act(() => element('summary').click());
        act(() => button('Медленная загрузка').click());
        expect(document.body.textContent).toContain(loggerDictionaries.ru.loading);
        expect(button('Перезагрузить').disabled).toBe(true);
        await act(async () => button('Ошибка при открытии').click());
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60000);
        });
        expect(document.querySelector('form')).toBeNull();
        expect(element('aside p').textContent).toBe(`${loggerDictionaries.ru.errorRead} ${loggerDictionaries.ru.errorInternal}`);
        const scenario = element('#logger-scenario');
        press(scenario, 'ArrowDown');
        press(scenario, 'ArrowUp');
        press(scenario, 'Enter');
        expect(scenario.textContent).toContain('Обычный');
        await act(async () => button('Перезагрузить').click());
        expect(document.querySelectorAll('form')).toHaveLength(1);
        expect(button('Сохранить').disabled).toBe(true);
        expect(publish).toHaveBeenCalledOnce();
        expect(element('form footer').textContent).toContain(loggerDictionaries.ru.reloaded);
    });

    it('returns focus to Reload when a fast save disables the active submit button', async () => {
        act(() => element('form [role="switch"]').click());
        const save = button('Сохранить');
        save.focus();
        await act(async () => save.click());
        expect(save.disabled).toBe(true);
        expect(document.activeElement).toBe(button('Перезагрузить'));
    });

    it('reveals the already focused Save button as soon as a conflict appears', async () => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const scenario = element('#logger-scenario');
        for (let step = 0; step < 4; step++) press(scenario, 'ArrowDown');
        press(scenario, 'Enter');
        input('form input[type="number"]', '25');
        const submit = button('Сохранить');
        const scrollIntoView = vi.fn();
        submit.scrollIntoView = scrollIntoView;
        act(() => submit.focus());
        await act(async () => submit.click());
        expect(element('aside p').textContent).toBe(`${loggerDictionaries.ru.errorSave} ${loggerDictionaries.ru.errorConflict}`);
        expect(document.activeElement).toBe(submit);
        act(() => {
            vi.advanceTimersToNextFrame();
        });
        expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest' });
    });

    it('keeps the rejected directory highlighted until that field changes, without stealing focus', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        input(directorySelector, 'relative');
        await act(async () => button('Сохранить').click());
        const limit = element('form input[type="number"]');
        act(() => limit.focus());
        input('form input[type="number"]', '25');
        expect(document.activeElement).toBe(limit);
        act(() => element('form [role="switch"]').click());
        expect(element(directorySelector).dataset.invalid).toBe('true');
        expect(element('form').textContent).toContain(loggerDictionaries.ru.previewError);
        expect(document.querySelector('aside')).toBeNull();
        input(directorySelector, 'C:/next');
        expect(element(directorySelector).dataset.invalid).toBeUndefined();
    });

    it('restores the enabled Save opener when Escape cancels only the directory change', async () => {
        await act(async () => button('Перезагрузить').click());
        input('form input[type="number"]', '25');
        input(directorySelector, 'D:/new');
        const submit = button('Сохранить');
        act(() => submit.focus());
        await act(async () => submit.click());
        press(element(modalSelector), 'Escape');
        expect(document.activeElement).toBe(submit);
        expect(submit.disabled).toBe(false);
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('');
        expect(document.querySelector<HTMLInputElement>('form input[type="number"]')?.value).toBe('25');
    });

    it('keeps one draft and four independent masking lists through language, theme and width changes', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const form = element('form');
        expect(form.compareDocumentPosition(element('main footer:last-child h3')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(document.querySelectorAll('form article')).toHaveLength(4);
        act(() => button('Настроить @kalex/dsh-agents-router').click());
        const lists = [...form.querySelectorAll('details')];
        expect(lists).toHaveLength(4);
        const entries = ['email', 'user.email', 'address', 'profile.address'];
        for (const [index, list] of lists.entries()) {
            act(() => list.querySelector<HTMLButtonElement>(':scope > button')?.click());
            expect(document.activeElement).toBe(list.querySelector('input'));
            input(`input[id="${list.querySelector('input')?.id}"]`, entries[index] ?? '');
        }
        act(() => button('360 px').click());
        act(() => button('Светлая тема').click());
        act(() => button('EN').click());
        expect(element('form')).toBe(form);
        expect(form.closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
        expect(form.closest('main')?.dataset.width).toBe('360');
        expect(form.textContent).toContain('Unsaved changes');
        await act(async () => button('Save').click());
        expect(element('form footer [role="status"]').textContent).toBe(loggerDictionaries.en.saved);
        await act(async () => button('Reload').click());
        expect(element('form footer [role="status"]').textContent).toBe(loggerDictionaries.en.reloaded);
        act(() => button('Configure @kalex/dsh-agents-router').click());
        expect([...document.querySelectorAll<HTMLInputElement>('details input')].map(field => field.value)).toEqual(entries);
        expect(document.querySelectorAll('form')).toHaveLength(1);
        expect(publish).not.toHaveBeenCalled();
        expect(document.querySelectorAll('aside')).toHaveLength(0);
    });

    it('allows keyboard cancellation, then confirms both path lists and warns after a committed cleanup failure', async () => {
        vi.useFakeTimers();
        const scenario = element('#logger-scenario');
        press(scenario, 'ArrowDown');
        press(scenario, 'ArrowUp');
        press(scenario, 'Enter');
        expect(scenario.textContent).toContain('Ошибка очистки');
        input(directorySelector, 'C:/demo-logs');
        const submit = button('Сохранить');
        submit.focus();
        await act(async () => submit.click());
        const modal = element(modalSelector);
        expect(document.activeElement).toBe(modal);
        expect(modal.getAttribute('role')).toBe('dialog');
        expect(modal.getAttribute('aria-label')).toBe(loggerDictionaries.ru.pathTitle);
        expect(modal.textContent).toContain('Файлов под управлением Logger: 2');
        expect(modal.textContent).toContain('Других файлов: 1');
        expect(modal.textContent).toContain('@kalex-dsh-agents-router.jsonl');
        expect(modal.textContent).toContain('notes.txt');
        press(modal, 'Escape');
        expect(document.activeElement).toBe(element(directorySelector));
        expect(submit.disabled).toBe(true);
        expect(document.querySelector('aside')).toBeNull();
        input(directorySelector, 'C:/demo-logs');
        await act(async () => submit.click());
        await act(async () => button('Сменить').click());
        expect(element('aside[data-severity="warning"] p').textContent).toBe(loggerDictionaries.ru.cleanupFailed);
        expect(element('form').textContent).toContain('C:/demo-logs');
        expect(button('Сохранить').disabled).toBe(true);
        act(() => {
            vi.advanceTimersByTime(9999);
        });
        act(() => button('EN').click());
        expect(element('aside p').textContent).toBe(loggerDictionaries.en.cleanupFailed);
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(document.querySelector('aside[data-queued]')).toBeNull();
    });

    it('returns focus on Escape and keeps the complete draft when a confirmed reload fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const scenario = element('#logger-scenario');
        press(scenario, 'ArrowDown');
        press(scenario, 'ArrowDown');
        press(scenario, 'Enter');
        expect(scenario.textContent).toContain('Ошибка перезагрузки');
        input(directorySelector, 'C:/draft');
        input('form input[type="number"]', '15.1');
        const reload = button('Перезагрузить');
        act(() => reload.focus());
        act(() => reload.click());
        press(element(modalSelector), 'Escape');
        expect(document.activeElement).toBe(reload);
        act(() => reload.click());
        await act(async () => button('Сбросить и перезагрузить').click());
        expect(element('aside[data-severity="error"] p').textContent).toBe(
            `${loggerDictionaries.ru.errorRead} ${loggerDictionaries.ru.errorInternal}`
        );
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('C:/draft');
        expect(document.querySelector<HTMLInputElement>('form input[type="number"]')?.value).toBe('15.1');
        expect(button('Сохранить').disabled).toBe(false);
    });

    it.each(['reload', 'change', 'save'] as const)(
        'keeps progress in view during a slow %s without stealing focus on completion',
        async operation => {
            vi.useFakeTimers();
            choose('slow');
            const ru = loggerDictionaries.ru;
            const reading = operation === 'reload';
            input('form input[type="number"]', '18');
            if (operation === 'change') input(directorySelector, 'D:/logs');
            const action = button(reading ? ru.reload : ru.save);
            act(() => {
                action.focus();
                action.click();
            });
            if (operation === 'change')
                await act(async () => {
                    await vi.advanceTimersByTimeAsync(2000);
                });
            if (operation !== 'save') act(() => button(reading ? ru.confirmReload : ru.confirmPath).click());
            await act(async () => {
                await vi.advanceTimersByTimeAsync(150);
            });
            const status = element('form footer [role="status"]');
            expect(status.textContent).toBe(reading ? ru.loading : ru.saving);
            expect(document.activeElement).toBe(status);
            expect(element('form footer').querySelector('button:enabled')).toBeNull();
            const outside = button('EN');
            if (reading) act(() => outside.focus());
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1850);
            });
            expect(document.activeElement).toBe(reading ? outside : button(ru.reload));
            expect(element('form footer [role="status"]').textContent).toBe(reading ? ru.reloaded : ru.saved);
            expect(document.querySelector('aside')).toBeNull();
        }
    );

    it.each(['delayedCleanup', 'delayedFailure'] as const)('reports %s only once on the other page or after returning', async scenario => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const publish = vi.spyOn(core, 'publishNotification');
        vi.useFakeTimers();
        choose(scenario);
        const cleanup = scenario === 'delayedCleanup';
        for (const backFirst of [true, false]) {
            const next = backFirst ? 'D:/logs' : 'D:/next';
            input(directorySelector, next);
            await act(async () => button('Сохранить').click());
            await act(async () => button('Сменить').click());
            expect(element('form footer').textContent).toContain(loggerDictionaries.ru.saving);
            expect(button('Сохранить').disabled).toBe(true);
            act(() => button('Другой плагин').click());
            expect(document.querySelector('form')).toBeNull();
            expect(document.body.textContent).not.toContain('Фактический путь');
            if (backFirst) {
                await act(async () => button('Вернуться в Logger').click());
                expect(document.querySelector('form')).toBeNull();
                expect(element('[data-slot] [role="status"]').textContent).toContain(loggerDictionaries.ru.loading);
            }
            expect(publish).not.toHaveBeenCalled();
            act(() => button('EN').click());
            await act(async () => button('Finish saving').click());
            expect(element('aside p').textContent).toBe(
                cleanup ? loggerDictionaries.en.cleanupFailed : `${loggerDictionaries.en.errorSave} ${loggerDictionaries.en.errorInternal}`
            );
            if (!backFirst) await act(async () => button('Back to Logger').click());
            expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe(next);
            expect(button('Save').disabled).toBe(cleanup);
            act(() => button('RU').click());
            act(() => {
                vi.advanceTimersByTime(9999);
            });
            expect(document.querySelectorAll('aside')).toHaveLength(1);
            act(() => {
                vi.advanceTimersByTime(1);
            });
            expect(document.querySelectorAll('aside')).toHaveLength(cleanup ? 0 : 1);
            dismissNotifications();
            expect(publish).toHaveBeenCalledOnce();
            publish.mockClear();
        }
    });

    it.each([true, false])('restores a rejected limit on re-entry, then forgets it on discard (back first: %s)', async backFirst => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const publish = vi.spyOn(core, 'publishNotification');
        const limit = 'form input[type="number"]';
        choose('delayedFailure');
        input(limit, '17.5');
        await act(async () => button('Сохранить').click());
        act(() => button('Другой плагин').click());
        if (backFirst) await act(async () => button('Вернуться в Logger').click());
        await act(async () => button('Завершить запись').click());
        if (!backFirst) await act(async () => button('Вернуться в Logger').click());
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('17.5');
        expect(button('Сохранить').disabled).toBe(false);
        expect(publish).toHaveBeenCalledOnce();
        dismissNotifications();
        input(limit, '22');
        act(() => button('Другой плагин').click());
        await act(async () => button('Вернуться в Logger').click());
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('22');
        act(() => button('Отменить').click());
        act(() => button('Другой плагин').click());
        await act(async () => button('Вернуться в Logger').click());
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('10');
        expect(button('Сохранить').disabled).toBe(true);
        expect(publish).toHaveBeenCalledOnce();
    });

    it('shows compact global and package limits after a successful reload', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const limit = 'form input[type="number"]';
        const plugin = 'form article input[type="number"]';
        expand();
        input(limit, '15.100');
        input(plugin, '18.3');
        await act(async () => button('Сохранить').click());
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('15.100');
        await act(async () => button('Перезагрузить').click());
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('15.1');
        expand();
        expect(document.querySelector<HTMLInputElement>(plugin)?.value).toBe('18.3');
        expect(button('Сохранить').disabled).toBe(true);
        expect(publish).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        'keeps the exact global and package limits after a failed directory change (back first: %s)',
        async backFirst => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const limit = 'form input[type="number"]';
            const plugin = 'form article input[type="number"]';
            choose('delayedFailure');
            expand();
            input(limit, '15.100');
            input(plugin, '18.3');
            input(directorySelector, 'D:/logs');
            await act(async () => button('Сохранить').click());
            await act(async () => button('Сменить').click());
            act(() => button('Другой плагин').click());
            if (backFirst) await act(async () => button('Вернуться в Logger').click());
            await act(async () => button('Завершить запись').click());
            if (!backFirst) await act(async () => button('Вернуться в Logger').click());
            dismissNotifications();
            expand();
            expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('15.100');
            expect(document.querySelector<HTMLInputElement>(plugin)?.value).toBe('18.3');
            input(plugin, '17.70');
            act(() => button('Другой плагин').click());
            await act(async () => button('Вернуться в Logger').click());
            expand();
            expect(document.querySelector<HTMLInputElement>(plugin)?.value).toBe('17.70');
            expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('15.100');
            expect(document.querySelector(modalSelector)).toBeNull();
            act(() => button('Отменить').click());
            expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('10');
            expect(document.querySelector<HTMLInputElement>(plugin)?.value).toBe('');
        }
    );

    it.each(['', 'D:/logs'].flatMap(path => ['stay', 'early', 'late'].map(order => ({ path, order }))))(
        'marks the current directory "$path" on rejected limit save ($order)',
        async ({ path, order }) => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const publish = vi.spyOn(core, 'publishNotification');
            const limit = 'form input[type="number"]';
            if (path) {
                input(directorySelector, path);
                await act(async () => button('Сохранить').click());
                await act(async () => button('Сменить').click());
            }
            choose(order === 'stay' ? 'pathRejected' : 'delayedPathRejected');
            input(limit, '17.5');
            await act(async () => button('Сохранить').click());
            if (order !== 'stay') {
                act(() => button('Другой плагин').click());
                if (order === 'early') await act(async () => button('Вернуться в Logger').click());
                await act(async () => button('Завершить запись').click());
                if (order === 'late') await act(async () => button('Вернуться в Logger').click());
            }
            expect(element(directorySelector).dataset.invalid).toBe('true');
            expect(document.activeElement).toBe(element(directorySelector));
            expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('17.5');
            expect(document.querySelector(modalSelector)).toBeNull();
            input(limit, '19');
            expect(element(directorySelector).dataset.invalid).toBe('true');
            input(directorySelector, 'D:/other');
            expect(element(directorySelector).dataset.invalid).toBeUndefined();
            expect(publish).not.toHaveBeenCalled();
        }
    );

    it.each([true, false])('restores a rejected path inline and requires a fresh preview (back first: %s)', async backFirst => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const publish = vi.spyOn(core, 'publishNotification');
        const limit = 'form input[type="number"]';
        const ru = loggerDictionaries.ru;
        choose('delayedPathRejected');
        input(limit, '22');
        input(directorySelector, 'D:/logs');
        await act(async () => button(ru.save).click());
        await act(async () => button(ru.confirmPath).click());
        act(() => button('Другой плагин').click());
        if (backFirst) await act(async () => button('Вернуться в Logger').click());
        await act(async () => button('Завершить запись').click());
        if (!backFirst) await act(async () => button('Вернуться в Logger').click());
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('22');
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('D:/logs');
        expect(document.activeElement).toBe(element(directorySelector));
        expect(element(directorySelector).dataset.invalid).toBe('true');
        expect(document.querySelector(modalSelector)).toBeNull();
        expect(button(ru.save).disabled).toBe(false);
        input(limit, '18');
        expect(element(directorySelector).dataset.invalid).toBe('true');
        input(directorySelector, 'D:/corrected');
        choose('normal');
        await act(async () => button(ru.save).click());
        expect(element(modalSelector).textContent).toContain('D:/corrected');
        await act(async () => button(ru.confirmPath).click());
        act(() => button('Другой плагин').click());
        await act(async () => button('Вернуться в Logger').click());
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('D:/corrected');
        expect(document.querySelector<HTMLInputElement>(limit)?.value).toBe('18');
        expect(button(ru.save).disabled).toBe(true);
        expect(publish).not.toHaveBeenCalled();
    });

    it.each([
        'pathRejected',
        'incompleteRead',
        'incompleteSave',
        'incompletePreview',
        'differentPreview',
        'previewUnavailable',
        'saveError'
    ] as const)('preserves the path and retries %s only on request', async scenario => {
        const publish = vi.spyOn(core, 'publishNotification');
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const ru = loggerDictionaries.ru;
        choose(scenario);
        input(directorySelector, 'D:/logs');
        input('form input[type="number"]', '31.25');
        const reload = scenario === 'incompleteRead';
        const preview = scenario === 'incompletePreview' || scenario === 'differentPreview' || scenario === 'previewUnavailable';
        await act(async () => button(reload ? ru.reload : ru.save).click());
        if (!preview) await act(async () => button(reload ? ru.confirmReload : ru.confirmPath).click());
        expect(document.querySelector(modalSelector)).toBeNull();
        const pathRejected = scenario === 'pathRejected';
        if (pathRejected) {
            expect(element(directorySelector).dataset.invalid).toBe('true');
            expect(document.activeElement).toBe(element(directorySelector));
            expect(document.querySelector('aside')).toBeNull();
        } else {
            const operation = reload ? ru.errorRead : preview ? ru.errorPreview : ru.errorSave;
            const reason =
                scenario === 'saveError' ? ru.errorInternal : scenario === 'previewUnavailable' ? ru.errorUnavailable : ru.errorResponse;
            expect(element('aside p').textContent).toBe(`${operation} ${reason}`);
            expect(element(directorySelector).dataset.invalid).toBeUndefined();
            dismissNotifications();
        }
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('D:/logs');
        expect(document.querySelector<HTMLInputElement>('form input[type="number"]')?.value).toBe('31.25');
        expect(element('form footer').textContent).toContain(ru.dirty);
        choose('normal');
        await act(async () => button(ru.save).click());
        expect(element(modalSelector).textContent).toContain('D:/logs');
        await act(async () => button(ru.confirmPath).click());
        expect(element('form footer').textContent).toContain(ru.saved);
        expect(button(ru.save).disabled).toBe(true);
        input(directorySelector, '');
        expect(element('form footer').textContent).toContain(ru.dirty);
        await act(async () => button(ru.save).click());
        await act(async () => button(ru.confirmPath).click());
        expect(element('form footer').textContent).toContain(ru.saved);
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('');
        expect(publish).toHaveBeenCalledTimes(pathRejected ? 0 : 1);
    });

    it.each(['before', 'after'])('ignores an old preview arriving %s reload cancellation and checks the same path again', async timing => {
        vi.useFakeTimers();
        const scenario = element('#logger-scenario');
        press(scenario, 'ArrowDown');
        press(scenario, 'ArrowUp');
        press(scenario, 'ArrowUp');
        press(scenario, 'Enter');
        expect(scenario.textContent).toContain('Задержка ответа');
        input(directorySelector, 'C:/pending');
        const save = button('Сохранить');
        act(() => save.click());
        expect(save.disabled).toBe(true);
        expect(document.activeElement).toBe(element(directorySelector));
        expect(element('form').textContent).toContain(loggerDictionaries.ru.previewLoading);
        act(() => button('Перезагрузить').click());
        const reloadDialog = element(modalSelector);
        expect(reloadDialog.getAttribute('aria-label')).toBe(loggerDictionaries.ru.reloadTitle);
        expect(reloadDialog.textContent).toContain(loggerDictionaries.ru.reloadWarning);
        if (timing === 'before')
            await act(async () => {
                await vi.advanceTimersByTimeAsync(2000);
            });
        expect(document.querySelectorAll(modalSelector)).toHaveLength(1);
        expect(document.activeElement).toBe(reloadDialog);
        press(reloadDialog, 'Escape');
        if (timing === 'after')
            await act(async () => {
                await vi.advanceTimersByTimeAsync(2000);
            });
        expect(document.querySelector(modalSelector)).toBeNull();
        expect(document.querySelector('aside')).toBeNull();
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('C:/pending');
        expect(save.disabled).toBe(false);
        act(() => save.click());
        expect(document.querySelector(modalSelector)).toBeNull();
        expect(element('form').textContent).toContain(loggerDictionaries.ru.previewLoading);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2000);
        });
        expect(document.querySelectorAll(modalSelector)).toHaveLength(1);
        expect(element(modalSelector).textContent).toContain('C:/pending');
        expect(document.querySelector('aside')).toBeNull();
    });
});
