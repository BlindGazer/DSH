// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Modal } from '../src/components/Modal/Modal.tsx';
import { ThemedSelect } from '../src/components/ThemedSelect/ThemedSelect.tsx';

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
function render(dialog = false, search = false) {
    const panel = (
        <section>
            <ThemedSelect
                value="0"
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
    return get('.dsh-select-trigger');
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
        if (this.classList.contains('dsh-select-trigger')) return field;
        if (this.classList.contains('dsh-select-menu')) return new DOMRect(88, 76, 220, 220);
        if (this.classList.contains('dsh-select-option'))
            return new DOMRect(88, 80 + Number(this.textContent?.split(' ')[1]) * 30, 210, 30);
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

it.each([true, false])('escapes clipping, inherits theme and tracks both edges (dialog: %s)', dialog => {
    const trigger = render(dialog);
    act(() => trigger.click());
    const menu = get('.dsh-select-menu');
    expect(menu.parentElement).toBe(dialog ? get('.dsh-modal-backdrop') : host);
    expect(get('section').contains(menu)).toBe(false);
    expect(menu.getAttribute('popover')).toBe('manual');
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
    expect(get('.dsh-select-menu').style.top).toBe('536px');
});

it.each([true, false])('scrolls to the last profile without moving the parent (dialog: %s)', dialog => {
    const trigger = render(dialog);
    const panel = get('section');
    panel.scrollTop = 44;
    key(trigger, 'Enter');
    const menu = get('.dsh-select-menu');
    key(trigger, 'ArrowUp');
    expect(menu.scrollTop).toBe(144);
    key(trigger, 'Enter');
    expect(change).toHaveBeenCalledWith('11');
    expect(panel.scrollTop).toBe(44);
    expect(close).not.toHaveBeenCalled();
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
    const menu = get('.dsh-select-menu');
    act(() => hide());
    expect(menu.isConnected).toBe(false);
    expect(disconnect).toHaveBeenCalledOnce();
});
