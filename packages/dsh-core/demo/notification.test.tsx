// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshLocaleCode } from '../src/index.ts';
import { backdrop, card, dismiss, more, mountNotifications, press, queued } from '../test/notification-fixture.ts';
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
        expect(element(`${queued} strong`).textContent).toBe('Shared host api.deepseek.com');
        expect(element(more).textContent).toBe('More: 1');
        act(() => element(more).click());
        expect(element(`${queued} p`).textContent).toContain('\n\nSelected models');
        act(() => element(dismiss).click());
        act(() => element(dismiss).click());
    });

    it('publishes all five plugin samples to the same queue', () => {
        act(() => root.render(<NotificationDemo locale="ru" theme="dark" onChangeLanguage={vi.fn()} />));
        act(() => button('Пять плагинов').click());
        expect(element(more).textContent).toBe('Ещё: 4');
        for (const source of ['Logger', 'Proxy Provider', 'Agents Router', 'Workspace Manager', 'OpenAI Hub']) {
            expect(element(queued).textContent).toContain(source);
            act(() => element(dismiss).click());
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
