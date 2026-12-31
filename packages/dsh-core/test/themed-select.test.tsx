// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Modal } from '../src/components/Modal/Modal.tsx';
import { ThemedSelect } from '../src/components/ThemedSelect/ThemedSelect.tsx';
import styles from '../src/theme/coreStyles.module.scss';

const menuSelector = '[data-testid="dsh-select-menu"]';
const options = Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: `Profile ${i}`, disabled: i === 1 }));
let host: HTMLDivElement;
let root: Root;
let field: DOMRect;
const change = vi.fn();
const close = vi.fn();
function get(selector: string) {
    const element = host.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    return element;
}
function key(element: HTMLElement, name: string) {
    act(() => {
        element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    });
}
function render(dialog = false, search = false, value = '0') {
    const panel = (
        <section>
            <ThemedSelect
                value={value}
                options={options}
                onChange={change}
                {...(search ? { search: { placeholder: 'Search', emptyText: 'No matches' } } : {})}
            />
        </section>
    );
    act(() =>
        root.render(
            dialog ? (
                <Modal open onClose={close}>
                    {panel}
                </Modal>
            ) : (
                panel
            )
        )
    );
    return get('[data-testid="dsh-select-trigger"]');
}
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('innerWidth', 320);
    vi.stubGlobal('innerHeight', 640);
    host = document.createElement('div');
    host.className = 'dsh-core-root';
    host.dataset.theme = 'custom';
    document.body.append(host);
    root = createRoot(host);
    field = new DOMRect(100, 40, 220, 32);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(370);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid === 'dsh-select-trigger') return field;
        if (this.dataset.testid === 'dsh-select-menu') return new DOMRect(88, 76, 220, Number.parseFloat(this.style.maxHeight) || 370);
        if (this.dataset.testid === 'dsh-select-option')
            return new DOMRect(88, 80 + Number(this.textContent?.split(' ')[1]) * 30 - (this.parentElement?.scrollTop ?? 0), 210, 30);
        return new DOMRect();
    });
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

it('shows the full clipped value on hover and keyboard focus, including a changed or reverted selection', () => {
    const trigger = render();
    const label = get(`.${styles['dsh-select-label']}`);
    const hint = () => host.querySelector(`.${styles['dsh-tooltip-content']}`)?.textContent;
    const hover = () =>
        act(() => {
            trigger.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
        });
    hover();
    expect(hint()).toBeUndefined();
    const width = vi.spyOn(label, 'scrollWidth', 'get').mockReturnValue(350);
    hover();
    expect(hint()).toBe('Profile 0');
    render(false, false, '2');
    expect(hint()).toBe('Profile 2');
    render();
    expect(hint()).toBe('Profile 0');
    act(() => {
        trigger.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
    });
    expect(hint()).toBeUndefined();
    key(host, 'Tab');
    act(() => trigger.focus());
    expect(hint()).toBe('Profile 0');
    key(trigger, 'ArrowDown');
    expect(hint()).toBeUndefined();
    key(trigger, 'Escape');
    hover();
    width.mockReturnValue(0);
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
    expect(hint()).toBeUndefined();
});

it.each([true, false])('escapes clipping, inherits theme and tracks both edges (dialog: %s)', dialog => {
    const trigger = render(dialog);
    act(() => trigger.click());
    const menu = get(menuSelector);
    expect(menu.parentElement).toBe(dialog ? get('[data-testid="dsh-modal-backdrop"]') : host);
    expect(get('section').contains(menu)).toBe(false);
    expect(menu.hasAttribute('popover')).toBe(typeof menu.showPopover === 'function');
    expect(menu.style.top).toBe('76px');
    expect(menu.style.width).toBe('220px');
    expect(menu.style.left).toBe('88px');
    expect(menu.style.maxHeight).toBe('220px');
    host.dataset.theme = 'light';
    expect(menu.closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
    field = new DOMRect(8, 570, 220, 32);
    act(() => {
        get('section').dispatchEvent(new Event('scroll'));
    });
    expect(menu.style.bottom).toBe('74px');
    expect(menu.style.top).toBe('');
    vi.stubGlobal('innerHeight', 300);
    field = new DOMRect(0, 142, 400, 32);
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
    expect(menu.style.maxHeight).toBe('126px');
    expect(menu.style.width).toBe('296px');
    expect(menu.style.left).toBe('12px');
    field = new DOMRect(0, -60, 220, 32);
    act(() => {
        get('section').dispatchEvent(new Event('scroll'));
    });
    expect(menu.isConnected).toBe(false);
});

it('prefers below when a short list fits', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(70);
    field = new DOMRect(0, 500, 220, 32);
    const trigger = render();
    act(() => trigger.click());
    expect(get(menuSelector).style.top).toBe('536px');
});

it.each([true, false])('scrolls to the last profile without moving the parent (dialog: %s)', dialog => {
    const trigger = render(dialog);
    const panel = get('section');
    panel.scrollTop = 44;
    key(trigger, 'Enter');
    const menu = get(menuSelector);
    key(trigger, 'ArrowUp');
    expect(menu.scrollTop).toBe(144);
    key(trigger, 'Enter');
    expect(change).toHaveBeenCalledWith('11');
    expect(panel.scrollTop).toBe(44);
    expect(close).not.toHaveBeenCalled();
});

it('reveals the selected last item after applying the height limit and keeps it visible after resize', () => {
    field = new DOMRect(20, 130, 220, 32);
    const trigger = render(false, false, '11');
    act(() => trigger.click());
    const menu = get(menuSelector);
    const active = get(`[data-testid="dsh-select-option"].${styles.active}`);
    expect(active.textContent).toBe('Profile 11');
    expect(active.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
    vi.stubGlobal('innerHeight', 300);
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
    expect(menu.style.maxHeight).toBe('122px');
    expect(active.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
    menu.scrollTop = 0;
    act(() => {
        menu.dispatchEvent(new Event('scroll'));
    });
    expect(menu.scrollTop).toBe(0);
});

it('closes when a panel hides the trigger inside the viewport', () => {
    const disconnect = vi.fn();
    let hide: () => void = vi.fn();
    vi.stubGlobal(
        'IntersectionObserver',
        class {
            constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
                hide = () => callback([{ isIntersecting: false }]);
            }
            observe() {}
            disconnect = disconnect;
        }
    );
    const trigger = render();
    act(() => trigger.click());
    const menu = get(menuSelector);
    act(() => hide());
    expect(menu.isConnected).toBe(false);
    expect(disconnect).toHaveBeenCalledOnce();
});

function pointerDown(node: Element) {
    act(() => {
        node.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
}
function typeQuery(value: string) {
    const input = get('input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
        setter?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

it('keeps focus and pointer events inside a detached list until a valid choice', () => {
    const trigger = render(true, true);
    act(() => trigger.click());
    const menu = get(menuSelector);
    expect(document.activeElement).toBe(get('input'));
    pointerDown(get('input'));
    const disabled = get('[data-testid="dsh-select-option"]:disabled');
    pointerDown(disabled);
    act(() => disabled.click());
    expect(change).not.toHaveBeenCalled();
    const option = get('[data-testid="dsh-select-option"]:last-child');
    pointerDown(option);
    act(() => option.focus());
    expect(menu.isConnected).toBe(true);
    act(() => option.click());
    expect(change).toHaveBeenCalledExactlyOnceWith('11');
    expect(menu.isConnected).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(close).not.toHaveBeenCalled();
});

it('filters, handles an empty search and resets on reopen', () => {
    const trigger = render(false, true);
    key(trigger, 'ArrowDown');
    const input = get('input');
    const menu = get(menuSelector);
    menu.scrollTop = 80;
    typeQuery('missing');
    expect(menu.textContent).toBe('No matches');
    key(input, 'Enter');
    expect(change).not.toHaveBeenCalled();
    typeQuery('PROFILE 1');
    expect(menu.scrollTop).toBe(0);
    expect(menu.querySelectorAll('button')).toHaveLength(2);
    key(input, 'ArrowDown');
    key(input, 'Enter');
    expect(change).toHaveBeenCalledExactlyOnceWith('11');
    act(() => trigger.click());
    expect(get(menuSelector).querySelectorAll('button')).toHaveLength(12);
});

it('skips disabled options with arrows and selects exactly once', () => {
    const trigger = render();
    key(trigger, 'Enter');
    key(trigger, 'ArrowDown');
    key(trigger, 'Enter');
    expect(change).toHaveBeenCalledExactlyOnceWith('2');
});

it.each([false, true])('dismisses the list before the parent dialog on Escape (search: %s)', search => {
    const trigger = render(true, search);
    act(() => trigger.click());
    const menu = get(menuSelector);
    key(search ? get('input') : trigger, 'Escape');
    expect(menu.isConnected).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(close).not.toHaveBeenCalled();
    key(trigger, 'Escape');
    expect(close).toHaveBeenCalledOnce();
});

it.each([false, true])('dismisses on outside focus or pointer without selecting (search: %s)', search => {
    const trigger = render(false, search);
    const outside = document.createElement('button');
    host.append(outside);
    act(() => trigger.click());
    pointerDown(outside);
    expect(host.querySelector(menuSelector)).toBeNull();
    act(() => trigger.click());
    act(() => outside.focus());
    expect(host.querySelector(menuSelector)).toBeNull();
    expect(document.activeElement).toBe(outside);
    expect(change).not.toHaveBeenCalled();
});

it('continues Tab from the field instead of the portal', () => {
    const trigger = render(false, true);
    act(() => trigger.click());
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => {
        get('input').dispatchEvent(tab);
    });
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(host.querySelector(menuSelector)).toBeNull();
});

it('releases the exact portal listeners on unmount', () => {
    const trigger = render();
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const windowAdd = vi.spyOn(window, 'addEventListener');
    const windowRemove = vi.spyOn(window, 'removeEventListener');
    act(() => trigger.click());
    const menu = get(menuSelector);
    act(() => root.render(null));
    expect(menu.isConnected).toBe(false);
    for (const type of ['pointerdown', 'focusin']) {
        const listener = add.mock.calls.find(([name]) => name === type)?.[1];
        expect(listener).toBeTypeOf('function');
        expect(remove).toHaveBeenCalledWith(type, listener, true);
    }
    for (const type of ['scroll', 'resize']) {
        const listener = windowAdd.mock.calls.find(([name]) => name === type)?.[1];
        expect(listener).toBeTypeOf('function');
        expect(windowRemove.mock.calls.some(([name, fn]) => name === type && fn === listener)).toBe(true);
    }
});
