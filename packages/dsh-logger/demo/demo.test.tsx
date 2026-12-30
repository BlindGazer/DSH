// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { loggerDictionaries } from '../src/shared/constants/localizations/logger.ts';
import { dismissNotifications } from '../test/dismissNotifications.ts';
import { LoggerDemo } from './src/LoggerDemo.tsx';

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

    it('offers retry after failed initial loading and ignores a previous slow opening', async () => {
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
        expect(element('aside p').textContent).toBe(loggerDictionaries.ru.errorRead);
        const scenario = element('#logger-scenario');
        press(scenario, 'ArrowDown');
        press(scenario, 'ArrowUp');
        press(scenario, 'Enter');
        expect(scenario.textContent).toContain('Обычный');
        await act(async () => button('Перезагрузить').click());
        expect(document.querySelectorAll('form')).toHaveLength(1);
        expect(button('Сохранить').disabled).toBe(true);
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
        expect(element('aside p').textContent).toBe(loggerDictionaries.ru.errorConflict);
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
        expect(element('aside p').textContent).toBe(loggerDictionaries.en.saved);
        await act(async () => button('Reload').click());
        act(() => button('Configure @kalex/dsh-agents-router').click());
        expect([...document.querySelectorAll<HTMLInputElement>('details input')].map(field => field.value)).toEqual(entries);
        expect(document.querySelectorAll('form')).toHaveLength(1);
        expect(document.querySelectorAll('aside')).toHaveLength(1);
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
        expect(element('aside[data-severity="error"] p').textContent).toBe(loggerDictionaries.ru.errorRead);
        expect(document.querySelector<HTMLInputElement>(directorySelector)?.value).toBe('C:/draft');
        expect(document.querySelector<HTMLInputElement>('form input[type="number"]')?.value).toBe('15.1');
        expect(button('Сохранить').disabled).toBe(false);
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
