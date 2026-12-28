// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { LoggerDemo } from '../demo/src/LoggerDemo.tsx';
import { loggerDictionaries } from '../src/shared/constants/localizations/logger.ts';
import { dismissNotifications } from './dismissNotifications.ts';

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
        act(() => button('EN').click());
        expect(element('aside p').textContent).toBe(loggerDictionaries.en.cleanupFailed);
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
        expect(element('form').textContent).toContain(loggerDictionaries.ru.previewLoading);
        act(() => button('Перезагрузить').click());
        const reloadDialog = element(modalSelector);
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
