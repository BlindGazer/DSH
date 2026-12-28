// @vitest-environment jsdom
import { act, type ReactNode, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationDemo } from '../demo/src/NotificationDemo.tsx';
import {
    type DshLocaleCode,
    type DshThemeMode,
    Modal,
    NotificationHost,
    type NotificationInput,
    publishNotification,
    registerNotificationHost,
    TestId,
    withDshTheme
} from '../src/index.ts';

const notice: NotificationInput = {
    source: 'Proxy Provider',
    severity: 'warning',
    title: { ru: 'Общий адрес', en: 'Shared host' },
    message: locale => (locale === 'ru' ? 'Проверьте маршруты.' : 'Check the routes.')
};
const second: NotificationInput = { source: 'Logger', severity: 'success', title: 'Saved', message: 'Settings updated.' };
const Slot = withDshTheme(NotificationHost);
let container: HTMLDivElement;
let root: Root;

function element(selector: string): HTMLElement {
    const target = container.querySelector<HTMLElement>(selector);
    if (!target) throw new Error(`Missing ${selector}`);
    return target;
}

const getSnapshot = () => ({ active: 'ru' as const, revision: 1 });

function renderHosts(OtherHost: typeof NotificationHost, locale: string, colorScheme: DshThemeMode, first = true, dialog?: ReactNode) {
    act(() =>
        root.render(
            <StrictMode>
                <section id="first">{first && <Slot locale={locale} useTheme={select => select({ active: { colorScheme } })} />}</section>
                <section id="second">
                    <OtherHost locale={locale} theme={colorScheme} />
                    {dialog}
                </section>
            </StrictMode>
        )
    );
}

function press(key: string, shiftKey = false) {
    const event = new KeyboardEvent('keydown', { key, shiftKey, cancelable: true, bubbles: true });
    act(() => {
        document.activeElement?.dispatchEvent(event);
    });
    return event;
}

const card = `[data-testid="${TestId.Common.ModalCard}"]`;
const closeModal = `[data-testid="${TestId.Common.ModalClose}"]`;
const backdrop = `[data-testid="${TestId.Common.ModalBackdrop}"]`;
const queued = 'aside[data-queued]';
const dismiss = `${queued} [data-testid="${TestId.Common.IconButton}"]`;
const copy = `${queued} [data-testid="${TestId.Common.Button}"]`;
const more = `${queued} [data-testid="${TestId.Common.Button}"]:last-child`;

beforeEach(() => {
    // Очередь живёт дольше всех React-корней. Изолируем её даже при падении до закрытия карточек.
    const key = Symbol.for('@kalex/dsh-core/notification-queue/v1');
    const previous = Object.getOwnPropertyDescriptor(document, key);
    Reflect.deleteProperty(document, key);
    return () => {
        if (previous) Object.defineProperty(document, key, previous);
        else Reflect.deleteProperty(document, key);
    };
});

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.getSelection()?.removeAllRanges();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('NotificationHost (document queue)', () => {
    it('keeps the focused page control clear of the single floating notice without moving its own actions', () => {
        vi.stubGlobal('innerHeight', 640);
        renderHosts(NotificationHost, 'en', 'light', true, <input id="field" />);
        const field = element('#field');
        const bounds = vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 535, 160, 32));
        const measure = HTMLElement.prototype.getBoundingClientRect;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.matches(queued)) return new DOMRect(12, this.hasAttribute('data-top') ? 12 : 493, 396, 135);
            return measure.call(this);
        });
        field.focus();
        act(() => publishNotification(notice));
        const floating = element(queued);
        expect(floating.hasAttribute('data-top')).toBe(true);
        expect(document.activeElement).toBe(field);
        act(() => element(copy).focus());
        window.dispatchEvent(new Event('resize'));
        expect(floating.hasAttribute('data-top')).toBe(true);
        bounds.mockReturnValue(new DOMRect(40, 40, 160, 32));
        act(() => field.focus());
        expect(floating.hasAttribute('data-top')).toBe(false);
        bounds.mockReturnValue(new DOMRect(40, 458, 160, 32));
        container.dispatchEvent(new Event('scroll'));
        expect(floating.hasAttribute('data-top')).toBe(true);
        bounds.mockReturnValue(new DOMRect(500, 535, 160, 32));
        window.dispatchEvent(new Event('resize'));
        expect(floating.hasAttribute('data-top')).toBe(false);
        act(() => element(dismiss).click());
        bounds.mockClear();
        window.dispatchEvent(new Event('resize'));
        container.dispatchEvent(new Event('scroll'));
        expect(bounds).not.toHaveBeenCalled();
    });

    it('does not propagate translation errors or put them in the queue', () => {
        const fail = vi.fn(() => {
            throw new Error('Internal detail');
        });
        act(() => root.render(<NotificationHost locale="en" theme="light" />));
        act(() => publishNotification({ ...notice, title: fail }));
        expect(fail).toHaveBeenCalledOnce();
        expect(container.querySelector(queued)).toBeNull();
    });

    it('registers one localized overlay and returns its disposer without manual locale subscriptions', () => {
        const dispose = vi.fn();
        const register = vi.fn(() => dispose);
        const inject = vi.fn((_slot: string, callback: () => () => void) => callback());
        const subscribe = vi.fn(() => dispose);
        const release = registerNotificationHost(
            {
                slots: { inject, register },
                locale: { getSnapshot, getLocale: getSnapshot, subscribe, register: () => dispose, bind: () => key => key }
            },
            'demo',
            'demo.notifications'
        );
        expect(inject).toHaveBeenCalledExactlyOnceWith('shell.overlay', expect.any(Function));
        expect(register).toHaveBeenCalledExactlyOnceWith(
            { name: 'shell.overlay', id: 'demo.notifications', locale: 'demo' },
            expect.any(Function)
        );
        expect(subscribe).not.toHaveBeenCalled();
        release();
        expect(dispose).toHaveBeenCalledOnce();
    });

    it('passes ownership between independent Core copies inside the second dialog and retains translations across remounts', async () => {
        vi.resetModules();
        const other = await import('../src/index.ts');
        expect(other.publishNotification).not.toBe(publishNotification);
        expect(other.Modal).not.toBe(Modal);
        const title = { en: 'Shared host', ru: 'Общий адрес' };
        const message = vi.fn((locale: DshLocaleCode) => (locale === 'ru' ? 'Проверьте маршруты.' : 'Check the routes.'));
        publishNotification({ ...notice, title, message });
        title.ru = 'Changed';
        other.publishNotification(notice);
        other.publishNotification(second);
        renderHosts(other.NotificationHost, 'ru-RU', 'dark');
        expect(container.querySelectorAll(queued)).toHaveLength(1);
        expect(element(`#first ${queued}`).textContent).toContain('Proxy Provider / Предупреждение');
        expect(element(`${queued} strong`).textContent).toBe('Общий адрес');
        expect(element(more).textContent).toBe('Ещё: 1');
        expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
        renderHosts(other.NotificationHost, 'en', 'light');
        expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
        expect(element(`#first ${queued} p`).textContent).toBe('Check the routes.');

        const dialog = (
            <div className="dsh-core-root" data-theme="custom">
                <other.Modal open onClose={() => undefined}>
                    <input />
                </other.Modal>
            </div>
        );
        renderHosts(other.NotificationHost, 'en', 'light', true, dialog);
        const dock = element(`#second ${card} + div`);
        const checkDock = () => {
            expect(document.querySelectorAll(queued)).toHaveLength(1);
            expect(element(queued).parentElement).toBe(dock);
            expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('custom');
            expect(element(`${queued} strong`).textContent).toBe('Shared host');
            expect(element(`${queued} p`).textContent).toBe('Check the routes.');
            expect(element(more).textContent).toBe('More: 1');
        };
        checkDock();
        renderHosts(other.NotificationHost, 'en', 'light', false, dialog);
        checkDock();
        expect(document.activeElement).toBe(element(`${card} input`));
        press('Tab');
        expect(document.activeElement).toBe(element(dismiss));
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await act(async () => element(copy).click());
        expect(writeText).toHaveBeenCalledExactlyOnceWith('Shared host\nCheck the routes.');
        act(() => element(more).click());
        expect(dock.textContent).toContain('Logger / Success');
        renderHosts(other.NotificationHost, 'ru', 'dark', false);
        expect(container.querySelectorAll(queued)).toHaveLength(1);
        expect(element(`#second ${queued}`).textContent).toContain('Logger / Готово');
        act(() => element(dismiss).click());
        act(() => root.render(null));
        renderHosts(other.NotificationHost, 'en', 'light');
        expect(element(`${queued} strong`).textContent).toBe('Shared host');
        expect(element(queued).textContent).not.toContain('More:');
        expect(message).toHaveBeenCalledTimes(2);
        act(() => element(dismiss).click());
        expect(container.querySelector(queued)).toBeNull();
    });

    it('isolates feedback and late clipboard refusal for identical text from distinct entries', async () => {
        const pending = Promise.withResolvers<void>();
        const writeText = vi.fn().mockResolvedValueOnce(undefined).mockReturnValueOnce(pending.promise);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        act(() => root.render(<NotificationHost locale="en" theme="light" />));
        act(() => {
            publishNotification(second);
            publishNotification({ ...second, source: 'Router' });
        });
        await act(async () => element(copy).click());
        expect(element(queued).textContent).toContain('Copied');
        act(() => element(more).focus());
        act(() => element(more).click());
        expect(document.activeElement).toBe(element(more));
        expect(element(queued).textContent).toContain('Router / Success');
        expect(element(queued).textContent).not.toContain('Copied');
        act(() => element(copy).click());
        act(() => element(dismiss).click());
        await act(async () => pending.reject(new Error('denied')));
        expect(element(queued).textContent).toContain('Logger / Success');
        expect(element(queued).textContent).not.toContain('Text selected');
        expect(window.getSelection()?.toString()).toBe('');
        act(() => element(dismiss).click());
    });

    it('copies only the visible title and message and ignores late clipboard refusal after switching', async () => {
        const pending = Promise.withResolvers<void>();
        const writeText = vi
            .fn()
            .mockReturnValueOnce(pending.promise)
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error('denied'));
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        act(() => root.render(<NotificationHost locale="en" theme="light" />));
        act(() => {
            publishNotification(notice);
            publishNotification(second);
        });
        act(() => element(copy).click());
        expect(writeText).toHaveBeenCalledWith('Shared host\nCheck the routes.');
        act(() => element(more).click());
        await act(async () => pending.reject(new Error('denied')));
        expect(window.getSelection()?.toString()).toBe('');
        await act(async () => element(copy).click());
        expect(writeText).toHaveBeenLastCalledWith('Saved\nSettings updated.');
        expect(element(queued).textContent).toContain('Copied');
        act(() => element(dismiss).click());
        expect(element(queued).textContent).not.toContain('Copied');
        await act(async () => element(copy).click());
        expect(element(queued).textContent).toContain('Text selected. Press Ctrl+C.');
        expect(window.getSelection()?.toString()).toBe('Shared host\nCheck the routes.');
        act(() => element(dismiss).click());
    });
});

describe('Modal (keyboard and queue)', () => {
    it('leaves native Tab and Shift+Tab available on scrollable text between the notification buttons', () => {
        act(() =>
            root.render(
                <>
                    <NotificationHost locale="en" theme="light" />
                    <Modal open onClose={() => undefined} title="Settings">
                        <input />
                    </Modal>
                </>
            )
        );
        act(() => publishNotification({ ...notice, message: 'Check the routes.\n'.repeat(80) }));
        const text = element(`${queued} div:has(> strong)`);
        // jsdom не вычисляет прокрутку и сам не фокусирует скроллеры, в отличие от Chromium.
        text.tabIndex = -1;
        act(() => text.focus());
        expect(document.activeElement).toBe(text);
        expect(press('Tab').defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(text);
        expect(press('Tab', true).defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(text);
        act(() => element(dismiss).click());
    });

    it('contains both directions of Tab from a programmatically focused heading', () => {
        act(() =>
            root.render(
                <>
                    <button type="button" id="outside">
                        Background
                    </button>
                    <NotificationHost locale="en" theme="light" />
                    <Modal open initialFocus="dialog" onClose={() => undefined}>
                        <h2 tabIndex={-1}>Settings</h2>
                        <input />
                        <button type="button" id="save">
                            Save
                        </button>
                        <p tabIndex={-1} id="trailing">
                            End
                        </p>
                    </Modal>
                </>
            )
        );
        element('h2').focus();
        expect(press('Tab', true).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(element('#save'));
        element('h2').focus();
        expect(press('Tab').defaultPrevented).toBe(false);
        element('#trailing').focus();
        expect(press('Tab', true).defaultPrevented).toBe(false);
        expect(press('Tab').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(element('input'));
        act(() => publishNotification(notice));
        element('#trailing').focus();
        expect(press('Tab').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(element(dismiss));
        act(() => element('h2').focus());
        press('Tab', true);
        expect(document.activeElement).toBe(element(copy));
        act(() => element(dismiss).click());
    });

    it('keeps Tab on the selected radio when the remaining controls are disabled', () => {
        act(() =>
            root.render(
                <Modal open onClose={() => undefined} closeDisabled title="Mode">
                    <input type="radio" name="group" />
                    <input type="radio" name="group" defaultChecked />
                    <input type="radio" name="group" />
                    <button type="button" disabled>
                        Save
                    </button>
                </Modal>
            )
        );
        const radio = element('input:checked');
        expect(document.activeElement).toBe(radio);
        const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        act(() => {
            radio.dispatchEvent(event);
        });
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(radio);
    });

    it('restores the original opener when parent and confirmation close together', () => {
        const close = vi.fn();
        const render = (depth: number) =>
            act(() =>
                root.render(
                    <>
                        <button type="button" id="gear">
                            Settings
                        </button>
                        {depth > 0 && (
                            <Modal open onClose={close}>
                                <button type="button" id="edit">
                                    Edit
                                </button>
                            </Modal>
                        )}
                        {depth > 1 && (
                            <Modal open onClose={close}>
                                <button type="button" id="confirm">
                                    Confirm
                                </button>
                            </Modal>
                        )}
                    </>
                )
            );
        render(0);
        const gear = element('#gear');
        gear.focus();
        render(1);
        expect(document.activeElement).toBe(element('#edit'));
        render(2);
        expect(document.activeElement).toBe(element('#confirm'));
        render(0);
        expect(document.activeElement).toBe(gear);
    });

    it('includes notification actions in both directions, restores the opener and keeps the notice after Escape', () => {
        const render = (open: boolean) =>
            act(() =>
                root.render(
                    <>
                        <button type="button" id="opener">
                            Open
                        </button>
                        <NotificationHost locale="en" theme="light" />
                        <div data-theme="custom" className="dsh-core-root">
                            <Modal
                                open={open}
                                title="Settings"
                                initialFocus="dialog"
                                onClose={close}
                                footer={
                                    <button type="button" id="save">
                                        Save
                                    </button>
                                }>
                                <input />
                            </Modal>
                        </div>
                    </>
                )
            );
        const close = vi.fn();
        render(false);
        element('#opener').focus();
        act(() => publishNotification(notice));
        render(true);
        expect(document.activeElement).toBe(element(card));
        expect(element(`${backdrop} ${queued}`).closest('[data-theme]')?.getAttribute('data-theme')).toBe('custom');
        act(() => publishNotification(second));
        element('#save').focus();
        press('Tab');
        expect(document.activeElement).toBe(element(dismiss));
        press('Tab', true);
        expect(document.activeElement).toBe(element('#save'));
        act(() => element(more).focus());
        press('Tab');
        expect(document.activeElement).toBe(element(closeModal));
        press('Tab', true);
        expect(document.activeElement).toBe(element(more));
        act(() => element(dismiss).click());
        act(() => element(dismiss).focus());
        press('Escape');
        expect(close).toHaveBeenCalledOnce();
        render(false);
        expect(document.activeElement).toBe(element('#opener'));
        expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
        act(() => element(dismiss).click());
    });

    it('only closes the upper dialog and blocks all three close paths while busy', () => {
        const closeParent = vi.fn();
        const closeChild = vi.fn();
        const render = (child: boolean, busy: boolean) =>
            act(() =>
                root.render(
                    <>
                        <NotificationHost locale="en" theme="light" />
                        <Modal open onClose={closeParent}>
                            <button type="button" id="parent">
                                Confirm
                            </button>
                        </Modal>
                        <section id="child">
                            <Modal open={child} closeDisabled={busy} onClose={closeChild} title="Delete?">
                                Details
                            </Modal>
                        </section>
                    </>
                )
            );
        render(false, false);
        expect(document.activeElement).toBe(element('#parent'));
        render(true, true);
        press('Escape');
        act(() => {
            element(closeModal).click();
            element(`#child ${backdrop} > button`).click();
            publishNotification(notice);
        });
        expect(closeChild).not.toHaveBeenCalled();
        expect(element(`#child ${queued}`).dataset.severity).toBe('warning');
        act(() => element(dismiss).click());
        expect(document.activeElement).toBe(element(`#child ${card}`));
        render(true, false);
        press('Escape');
        expect(closeChild).toHaveBeenCalledOnce();
        expect(closeParent).not.toHaveBeenCalled();
        render(false, false);
        expect(document.activeElement).toBe(element('#parent'));
        press('Escape');
        expect(closeParent).toHaveBeenCalledOnce();
    });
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
