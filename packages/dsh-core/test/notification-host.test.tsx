// @vitest-environment jsdom
import { act, type ReactNode, StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import { backdrop, card, copy, dismiss, more, mountNotifications, press, queued } from './notification-fixture.ts';
import { focusWhilePressed, mockNoticeOverlap } from './utils/tests/mocks/noticeOverlap.ts';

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
let element: (selector: string) => HTMLElement;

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

const closeModal = `[data-testid="${TestId.Common.ModalClose}"]`;

beforeEach(() => {
    const fixture = mountNotifications();
    ({ container, root, element } = fixture);
    return fixture.cleanup;
});

describe('NotificationHost (document queue)', () => {
    it.each(['success', 'info', 'warning', 'error'] as const)('renders one selectable %s message and two named icon actions', severity => {
        act(() => root.render(<NotificationHost locale="en" theme="light" />));
        const message = `Home: refresh models.\n${'LongId'.repeat(80)}`;
        act(() => publishNotification({ source: 'OpenAI Hub', severity, message }));
        const panel = element(queued);
        expect(panel.getAttribute('aria-label')).toBe(`OpenAI Hub / ${severity[0]?.toUpperCase()}${severity.slice(1)}`);
        expect(panel.textContent).toBe(`OpenAI Hub${message}`);
        expect(panel.querySelector('strong')).toBeNull();
        expect(panel.querySelectorAll('button')).toHaveLength(2);
        expect(element(copy).getAttribute('aria-label')).toBe('Copy');
        expect(element(dismiss).getAttribute('aria-label')).toBe('Dismiss notification');
        expect(element(`${queued} p`).getAttribute('role')).toBe(severity === 'error' ? 'alert' : 'status');
    });

    it('restores a hovered hint on motion inside the same button and keeps the keyboard hint after pointer exit', () => {
        renderHosts(NotificationHost, 'en', 'light');
        act(() => publishNotification(notice));
        const close = element(dismiss);
        const hint = close.closest('[data-anchored]');
        const pointer = (type: string) =>
            act(() => {
                close.dispatchEvent(new MouseEvent(type, { bubbles: true }));
            });
        pointer('pointerover');
        press('Tab');
        act(() => close.focus());
        press('Tab', true);
        act(() => element(copy).focus());
        expect(hint?.textContent).toBe('');
        pointer('pointermove');
        expect(hint?.textContent).toBe('Close');
        press('Tab');
        act(() => close.focus());
        pointer('pointerout');
        expect(hint?.textContent).toBe('Close');
        act(() => close.blur());
        expect(hint?.textContent).toBe('');
    });

    it.each(['keyboard', 'mouse'])('keeps the dismiss hint for the next entry under the same %s target', input => {
        renderHosts(NotificationHost, 'ru', 'light');
        act(() => {
            publishNotification(notice);
            publishNotification(second);
        });
        const close = element(dismiss);
        if (input === 'keyboard') {
            press('Tab');
            act(() => close.focus());
            press('Enter');
        } else {
            act(() => {
                close.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
            });
        }
        act(() => close.click());
        expect(element(dismiss)).toBe(close);
        expect(element(queued).dataset.severity).toBe('success');
        expect(close.closest('[data-anchored]')?.textContent).toBe('Закрыть');
        act(() => close.click());
        expect(container.querySelector(queued)).toBeNull();
    });

    it('reserves the actual height and reveals only covered page controls without moving the notice', () => {
        vi.stubGlobal('innerHeight', 640);
        renderHosts(NotificationHost, 'en', 'light', true, <input id="field" />);
        const field = element('#field');
        const reveal = vi.fn();
        field.scrollIntoView = reveal;
        const space = () => field.ownerDocument.documentElement.style.getPropertyValue('--dsh-notice-space');
        const bounds = vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 535, 160, 32));
        const measure = HTMLElement.prototype.getBoundingClientRect;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.matches(queued)) return new DOMRect(16, 489, 388, 135);
            return measure.call(this);
        });
        field.focus();
        act(() => publishNotification(notice));
        const floating = element(queued);
        expect(floating.hasAttribute('data-top')).toBe(false);
        expect(space()).toBe('163px');
        expect(reveal).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });
        reveal.mockClear();
        expect(document.activeElement).toBe(field);
        act(() => element(copy).focus());
        window.dispatchEvent(new Event('resize'));
        expect(floating.hasAttribute('data-top')).toBe(false);
        bounds.mockReturnValue(new DOMRect(40, 40, 160, 32));
        act(() => field.focus());
        expect(floating.hasAttribute('data-top')).toBe(false);
        bounds.mockReturnValue(new DOMRect(40, 453, 160, 32));
        container.dispatchEvent(new Event('scroll'));
        expect(reveal).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('resize'));
        expect(reveal).toHaveBeenCalledTimes(1);
        bounds.mockReturnValue(new DOMRect(500, 535, 160, 32));
        window.dispatchEvent(new Event('resize'));
        expect(reveal).toHaveBeenCalledTimes(1);
        bounds.mockReturnValue(new DOMRect(40, 1200, 160, 32));
        window.dispatchEvent(new Event('resize'));
        expect(reveal).toHaveBeenCalledTimes(2);
        expect(document.activeElement).toBe(field);
        expect(floating.hasAttribute('data-top')).toBe(false);
        act(() => element(dismiss).click());
        expect(space()).toBe('');
        bounds.mockClear();
        window.dispatchEvent(new Event('resize'));
        container.dispatchEvent(new Event('scroll'));
        expect(bounds).not.toHaveBeenCalled();
    });

    it('does not move a partially covered pointer target until its click has a destination', () => {
        const action = vi.fn();
        renderHosts(
            NotificationHost,
            'en',
            'light',
            true,
            <button type="button" id="target" onClick={action}>
                Open
            </button>
        );
        act(() => publishNotification(notice));
        const target = element('#target');
        const reveal = mockNoticeOverlap(element(queued), target);
        act(() => focusWhilePressed(target));
        expect(reveal).not.toHaveBeenCalled();
        act(() => target.click());
        expect(action).toHaveBeenCalledTimes(1);
        expect(reveal).toHaveBeenCalledTimes(1);
        act(() => element(dismiss).click());
    });

    it.each(['Enter', ' '])('restores the hint when %j activates a pointer-focused dismiss button without refocusing', key => {
        renderHosts(NotificationHost, 'en', 'light');
        act(() => {
            publishNotification(notice);
            publishNotification(second);
            publishNotification({ ...notice, severity: 'info' });
        });
        const close = element(dismiss);
        const anchor = close.closest('[data-anchored]');
        act(() => {
            close.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
            close.focus();
            close.click();
            close.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
        });
        expect(document.activeElement).toBe(close);
        expect(anchor?.textContent).toBe('');
        press(key);
        act(() => close.click());
        expect(element(queued).dataset.severity).toBe('info');
        expect(document.activeElement).toBe(close);
        expect(anchor?.textContent).toBe('Close');
        act(() => close.click());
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
        expect(element(`#first ${queued}`).getAttribute('aria-label')).toBe('Proxy Provider / Предупреждение');
        expect(element(`${queued} p`).textContent).toBe('Общий адрес: Проверьте маршруты.');
        expect(element(more).textContent).toBe('Ещё: 1');
        expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
        renderHosts(other.NotificationHost, 'en', 'light');
        expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
        expect(element(`#first ${queued} p`).textContent).toBe('Shared host: Check the routes.');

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
            expect(element(`${queued} p`).textContent).toBe('Shared host: Check the routes.');
            expect(element(more).textContent).toBe('More: 1');
        };
        checkDock();
        renderHosts(other.NotificationHost, 'en', 'light', false, dialog);
        checkDock();
        expect(document.activeElement).toBe(element(`${card} input`));
        press('Tab');
        expect(document.activeElement).toBe(element(more));
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await act(async () => element(copy).click());
        expect(writeText).toHaveBeenCalledExactlyOnceWith('Shared host: Check the routes.');
        act(() => element(more).click());
        expect(dock.querySelector(queued)?.getAttribute('aria-label')).toBe('Logger / Success');
        renderHosts(other.NotificationHost, 'ru', 'dark', false);
        expect(container.querySelectorAll(queued)).toHaveLength(1);
        expect(element(`#second ${queued}`).getAttribute('aria-label')).toBe('Logger / Готово');
        act(() => element(dismiss).click());
        act(() => root.render(null));
        renderHosts(other.NotificationHost, 'en', 'light');
        expect(element(`${queued} p`).textContent).toBe('Shared host: Check the routes.');
        expect(element(queued).textContent).not.toContain('More:');
        expect(message).toHaveBeenCalledTimes(2);
        act(() => element(dismiss).click());
        expect(container.querySelector(queued)).toBeNull();
    });

    it.each(['language', 'client', 'rotation'] as const)('keeps one pending write per entry across a change of %s', async change => {
        const pending = Promise.withResolvers<void>();
        const writeText = vi.fn(() => pending.promise);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        vi.resetModules();
        const other = await import('../src/index.ts');
        renderHosts(other.NotificationHost, 'ru', 'light');
        act(() => {
            publishNotification(notice);
            publishNotification(second);
        });
        act(() => element(copy).click());
        if (change === 'rotation') {
            act(() => element(more).click());
            act(() => element(more).click());
        }
        renderHosts(other.NotificationHost, 'en', 'dark', change !== 'client');
        act(() => element(copy).click());
        await act(async () => pending.reject(new Error('denied')));
        expect(writeText).toHaveBeenCalledExactlyOnceWith('Общий адрес: Проверьте маршруты.');
        expect(window.getSelection()?.toString()).toBe('Shared host: Check the routes.');
        expect(element(copy).getAttribute('aria-label')).toBe('Selected. Press Ctrl+C');
    });

    it('does not claim that a translation was copied when only the previous text was written', async () => {
        const pending = Promise.withResolvers<void>();
        const writeText = vi.fn(() => pending.promise);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        renderHosts(NotificationHost, 'ru', 'light');
        act(() => publishNotification(notice));
        act(() => element(copy).click());
        renderHosts(NotificationHost, 'en', 'light');
        await act(async () => pending.resolve());
        expect(element(copy).getAttribute('aria-label')).toBe('Copy');
        await act(async () => element(copy).click());
        expect(writeText).toHaveBeenLastCalledWith('Shared host: Check the routes.');
        expect(element(copy).getAttribute('aria-label')).toBe('Copied');
    });

    it('returns focus on final manual dismissal without stealing focus from another field', () => {
        renderHosts(
            NotificationHost,
            'en',
            'light',
            true,
            <>
                <button type="button" id="open">
                    Show
                </button>
                <input id="other" />
            </>
        );
        const opener = element('#open');
        opener.focus();
        act(() => {
            publishNotification(notice);
            publishNotification(second);
        });
        act(() => element(dismiss).focus());
        act(() => element(dismiss).click());
        expect(document.activeElement).toBe(element(dismiss));
        act(() => element(dismiss).click());
        expect(document.activeElement).toBe(opener);
        act(() => publishNotification(notice));
        element('#other').focus();
        act(() => element(dismiss).click());
        expect(document.activeElement).toBe(element('#other'));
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
        expect(element(copy).getAttribute('aria-label')).toBe('Copied');
        act(() => element(more).focus());
        act(() => element(more).click());
        expect(document.activeElement).toBe(element(more));
        expect(element(queued).getAttribute('aria-label')).toBe('Router / Success');
        expect(element(copy).getAttribute('aria-label')).toBe('Copy');
        act(() => element(copy).click());
        act(() => element(dismiss).click());
        await act(async () => pending.reject(new Error('denied')));
        expect(element(queued).getAttribute('aria-label')).toBe('Logger / Success');
        expect(element(copy).getAttribute('aria-label')).toBe('Copy');
        expect(window.getSelection()?.toString()).toBe('');
        act(() => element(dismiss).click());
    });

    it('copies the complete message once and ignores late clipboard refusal after switching', async () => {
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
        act(() => element(copy).click());
        expect(writeText).toHaveBeenCalledExactlyOnceWith('Shared host: Check the routes.');
        act(() => element(more).click());
        await act(async () => pending.reject(new Error('denied')));
        expect(window.getSelection()?.toString()).toBe('');
        await act(async () => element(copy).click());
        expect(writeText).toHaveBeenLastCalledWith('Saved: Settings updated.');
        expect(element(copy).getAttribute('aria-label')).toBe('Copied');
        act(() => element(dismiss).click());
        expect(element(copy).getAttribute('aria-label')).toBe('Copy');
        await act(async () => element(copy).click());
        expect(element(copy).getAttribute('aria-label')).toBe('Selected. Press Ctrl+C');
        expect(window.getSelection()?.toString()).toBe('Shared host: Check the routes.');
        act(() => element(dismiss).click());
    });
});

describe('Modal (keyboard and queue)', () => {
    it('reveals the restored field inside the resized dialog without scrolling the page or the notice', () => {
        renderHosts(
            NotificationHost,
            'ru',
            'dark',
            true,
            <>
                <button type="button" id="outside">
                    Page
                </button>
                <Modal open initialFocus="dialog" onClose={() => undefined}>
                    <button type="button" id="route">
                        Studio EU
                    </button>
                </Modal>
            </>
        );
        const dialog = element(card);
        const field = element('#route');
        const scroll = vi.fn();
        field.scrollIntoView = scroll;
        vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 16, 388, 485));
        const bounds = vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 566, 300, 32));
        act(() => publishNotification(notice));
        act(() => field.focus());
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'center', inline: 'nearest' });
        bounds.mockReturnValue(new DOMRect(40, 300, 300, 32));
        window.dispatchEvent(new Event('resize'));
        expect(scroll).toHaveBeenCalledTimes(1);
        bounds.mockReturnValue(new DOMRect(40, 480, 300, 32));
        window.dispatchEvent(new Event('resize'));
        expect(scroll).toHaveBeenCalledTimes(2);
        for (const other of [element(copy), element('#outside'), dialog]) {
            other.scrollIntoView = scroll;
            act(() => other.focus());
        }
        expect(scroll).toHaveBeenCalledTimes(2);
        act(() => element(dismiss).click());
        act(() => field.focus());
        expect(scroll).toHaveBeenCalledTimes(2);
    });

    it('resizes only the active dock and anchors both translated hints above their buttons', () => {
        let resize: () => void = vi.fn();
        const disconnect = vi.fn();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(update: () => void) {
                    resize = update;
                }
                observe() {}
                disconnect = disconnect;
            }
        );
        const dialog = (
            <Modal open onClose={() => undefined} title="Settings">
                <input />
            </Modal>
        );
        renderHosts(NotificationHost, 'en', 'light', true, dialog);
        act(() => publishNotification(notice));
        const floating = element(queued);
        const dock = floating.parentElement;
        const height = () => dock?.style.getPropertyValue('--dsh-notice-height');
        const bounds = vi.spyOn(floating, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 529, 388, 95));
        resize();
        expect(height()).toBe('95px');
        expect(document.documentElement.style.getPropertyValue('--dsh-notice-space')).toBe('');
        press('Tab');
        act(() => element(copy).focus());
        expect(element(copy).closest('[data-anchored]')?.textContent).toBe('Copy');
        renderHosts(NotificationHost, 'ru', 'dark', true, dialog);
        bounds.mockReturnValue(new DOMRect(16, 510, 388, 113.6));
        resize();
        expect(height()).toBe('114px');
        expect(document.activeElement).toBe(element(copy));
        act(() => element(dismiss).focus());
        expect(element(dismiss).closest('[data-anchored]')?.textContent).toBe('Закрыть');
        disconnect.mockClear();
        act(() => element(dismiss).click());
        expect(height()).toBe('');
        expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('wraps Tab after scrollable text and allows Shift+Tab back to the notification buttons', () => {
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
        const text = element(`${queued} p`);
        // jsdom не вычисляет прокрутку и сам не фокусирует скроллеры, в отличие от Chromium.
        text.tabIndex = -1;
        act(() => text.focus());
        expect(document.activeElement).toBe(text);
        expect(press('Tab', true).defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(text);
        expect(press('Tab').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(element(closeModal));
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
        expect(document.activeElement).toBe(element(copy));
        act(() => element('h2').focus());
        press('Tab', true);
        expect(document.activeElement).toBe(element(dismiss));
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
        expect(document.activeElement).toBe(element(more));
        press('Tab', true);
        expect(document.activeElement).toBe(element('#save'));
        act(() => element(dismiss).focus());
        press('Tab');
        expect(document.activeElement).toBe(element(closeModal));
        press('Tab', true);
        expect(document.activeElement).toBe(element(dismiss));
        act(() => element(dismiss).click());
        act(() => element(dismiss).focus());
        press('Escape');
        expect(close).toHaveBeenCalledOnce();
        render(false);
        expect(document.activeElement).toBe(element('#opener'));
        expect(element(queued).closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
        act(() => element(copy).focus());
        act(() => element(dismiss).focus());
        act(() => element(dismiss).click());
        expect(document.activeElement).toBe(element('#opener'));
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
