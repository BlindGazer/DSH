// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshLocaleCode } from '../src/index.ts';
import {
    advanceTime,
    backdrop,
    card,
    copy,
    dismiss,
    installTestClock,
    more,
    mountNotifications,
    press,
    queued
} from '../test/notification-fixture.ts';
import { NotificationDemo } from './src/NotificationDemo.tsx';

let container: HTMLDivElement;
let root: Root;
let element: (selector: string) => HTMLElement;

beforeEach(() => {
    const fixture = mountNotifications();
    ({ container, root, element } = fixture);
    return fixture.cleanup;
});

function button(label: string) {
    const match = Array.from(container.querySelectorAll('button')).find(item => item.textContent === label);
    if (!match) throw new Error(`Missing button: ${label}`);
    return match;
}

describe('Core notification demo', () => {
    it('translates pending and visible messages without resetting the selected radio or moving focus', () => {
        const render = (locale: DshLocaleCode) =>
            act(() => root.render(<NotificationDemo locale={locale} theme="light" onChangeLanguage={() => render('en')} />));
        render('ru');
        act(() => button('Предупреждение').click());
        act(() => button('Открыть диалог').click());
        const info = element('input[value="info"]');
        act(() => info.click());
        act(() => button('Показать').click());
        const language = button('English');
        language.focus();
        act(() => language.click());
        expect(document.activeElement).toBe(language);
        expect(info.matches(':checked')).toBe(true);
        expect(element(`${queued} p`).textContent).toContain('Imported 2 profiles without credentials.');
        expect(element(more).textContent).toBe('More: 1');
        act(() => element(more).click());
        expect(element(`${queued} p`).textContent).toBe('Home: no quota reset needed.');
        act(() => element(dismiss).click());
        act(() => element(dismiss).click());
    });

    it('replays all four states in order without duplicating the same samples', () => {
        act(() => root.render(<NotificationDemo locale="en" theme="light" onChangeLanguage={vi.fn()} />));
        act(() => button('Queue: 4 types').click());
        act(() => button('Queue: 4 types').click());
        for (const source of ['OpenAI Hub / Success', 'Workspace Manager / Error', 'Proxy Provider / Warning', 'OpenAI Hub / Info']) {
            expect(container.querySelectorAll(queued)).toHaveLength(1);
            expect(element(queued).getAttribute('aria-label')).toBe(source);
            expect(element(more).textContent).toBe('More: 3');
            act(() => element(more).click());
        }
        expect(element(queued).dataset.severity).toBe('success');
    });

    it('publishes all five plugin samples to the same queue', () => {
        act(() => root.render(<NotificationDemo locale="ru" theme="dark" onChangeLanguage={vi.fn()} />));
        act(() => button('Пять плагинов').click());
        expect(element(more).textContent).toBe('Ещё: 4');
        for (const source of ['Logger', 'Proxy Provider', 'Agents Router', 'OpenAI Hub', 'Workspace Manager']) {
            expect(element(queued).textContent).toContain(source);
            act(() => element(dismiss).click());
        }
        expect(container.querySelector(queued)).toBeNull();
    });

    it('uses only the demo clipboard and selects the translated action on failure', async () => {
        const writeText = vi.fn();
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        const onChangeLanguage = vi.fn();
        const render = (locale: DshLocaleCode) =>
            act(() => root.render(<NotificationDemo locale={locale} theme="dark" onChangeLanguage={onChangeLanguage} />));
        render('ru');
        act(() => button('Готово').click());
        await act(async () => element(copy).click());
        expect(element('output').textContent).toBe('Список моделей для аккаунта Home обновлён.');
        expect(element(copy).getAttribute('aria-label')).toBe('Скопировано');
        act(() => element(dismiss).click());
        act(() => element('input[type="checkbox"]').click());
        act(() => button('Ошибка').click());
        await act(async () => element(copy).click());
        expect(window.getSelection()?.toString()).toBe('Не удалось загрузить настройки. Сервер не ответил. Повторите попытку.');
        render('en');
        expect(element(copy).getAttribute('aria-label')).toBe('Copy');
        await act(async () => element(copy).click());
        expect(window.getSelection()?.toString()).toBe('Could not load settings. The server did not respond. Try again.');
        expect(writeText).not.toHaveBeenCalled();
    });

    it('holds a denial through translation and handoff, then selects only the current message', async () => {
        installTestClock();
        const onChangeLanguage = vi.fn();
        const render = (locale: DshLocaleCode) =>
            act(() => root.render(<NotificationDemo locale={locale} theme="light" onChangeLanguage={onChangeLanguage} />));
        render('ru');
        act(() => element('#demo-deny-clipboard').click());
        act(() => element('#demo-delay-clipboard').click());
        act(() => button('Информация').click());
        act(() => element(copy).click());
        render('en');
        act(() => button('Switch owner (A)').click());
        act(() => element(copy).click());
        expect(container.textContent).toContain('Clipboard requests: 1');
        expect(window.getSelection()?.toString()).toBe('');
        advanceTime(15000);
        await act(async () => element('#demo-delay-clipboard').click());
        expect(window.getSelection()?.toString()).toBe('Home: no quota reset needed.');
        expect(element(copy).getAttribute('aria-label')).toBe('Selected. Press Ctrl+C');
        expect(element('output').textContent).toBe('');
        window.getSelection()?.removeAllRanges();
        document.dispatchEvent(new Event('selectionchange'));
        act(() => button('Switch owner (B)').click());
        advanceTime(15000);
        expect(element(`${queued} p`).textContent).toBe('Home: no quota reset needed.');
    });

    it('shows the persistent Logger sample alone and starts the four deadlines only when each card appears', () => {
        installTestClock();
        act(() => root.render(<NotificationDemo locale="ru" theme="dark" onChangeLanguage={vi.fn()} />));
        act(() => button('Ошибка Logger').click());
        act(() => button('Очередь: 4 типа').click());
        advanceTime(30000);
        expect(element(queued).getAttribute('aria-label')).toBe('Logger / Ошибка');
        expect(element(more).textContent).toBe('Ещё: 4');
        act(() => element(dismiss).click());
        for (const [severity, duration] of [
            ['success', 5000],
            ['error', 10000],
            ['warning', 10000],
            ['info', 5000]
        ] as const) {
            advanceTime(duration - 1);
            expect(element(queued).dataset.severity).toBe(severity);
            advanceTime(1);
        }
        expect(container.querySelector(queued)).toBeNull();
    });

    it('cycles through all four real cards after a host handoff and publishes from the vertical group', () => {
        const changeLanguage = vi.fn();
        act(() =>
            root.render(
                <StrictMode>
                    <NotificationDemo locale="ru" theme="dark" onChangeLanguage={changeLanguage} />
                </StrictMode>
            )
        );
        for (const label of ['Предупреждение', 'Ошибка', 'Готово', 'Информация']) act(() => button(label).click());
        expect(element(`[data-client="A"] ${queued}`).dataset.severity).toBe('warning');
        expect(element(more).textContent).toBe('Ещё: 3');
        act(() => button('Сменить владельца (A)').click());
        for (const severity of ['warning', 'error', 'success', 'info']) {
            expect(element(`[data-client="B"] ${queued}`).dataset.severity).toBe(severity);
            act(() => element(dismiss).click());
        }
        const opener = button('Открыть диалог');
        opener.focus();
        act(() => opener.click());
        expect(document.activeElement).toBe(element(card));
        act(() => element('fieldset[data-layout="vertical"] input[value="info"]').click());
        act(() => element(`${card} > div:last-child > button:last-child`).click());
        expect(element(`${backdrop} ${queued}`).dataset.severity).toBe('info');
        press('Escape');
        expect(document.activeElement).toBe(opener);
        act(() => element(dismiss).click());
        expect(container.querySelector(queued)).toBeNull();
    });
});
