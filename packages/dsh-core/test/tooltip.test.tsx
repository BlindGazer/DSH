// @vitest-environment jsdom
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { compile } from 'sass';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IconButton } from '../src/components/Button/IconButton.tsx';
import { Tooltip } from '../src/components/Tooltip/Tooltip.tsx';
import styles from '../src/theme/coreStyles.module.scss';
import { buildThemeRules } from '../src/theme/palettes.ts';

const longLabel =
    'Выключение остановит автоматическое обновление лимитов. При включении они обновляются каждые 5 минут или каждую минуту, если осталось меньше 25%.';

function mount() {
    const host = document.createElement('div');
    host.dataset.theme = 'custom';
    document.body.append(host);
    const root = createRoot(host);
    const render = (label: string) =>
        act(() =>
            root.render(
                <div>
                    <Tooltip content={label}>Open</Tooltip>
                </div>
            )
        );
    return { host, root, render };
}

let view: ReturnType<typeof mount>;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    view = mount();
});
afterEach(() => {
    act(() => view.root.unmount());
    view.host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-input-modality');
});

it('keeps v2 B padding inside the cap and permits unbroken labels to wrap', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(compile(resolve(import.meta.dirname, '../src/theme/coreStyles.module.scss')).css);
    const rule = Array.from(sheet.cssRules).find(
        (row): row is CSSStyleRule => row instanceof CSSStyleRule && row.selectorText === '.dsh-tooltip-content'
    );
    expect(rule?.style.width).toBe('max-content');
    const expected = document.createElement('span').style;
    expected.maxWidth = 'min(300px, 100vw - 24px)';
    expect(rule?.style.maxWidth).toBe(expected.maxWidth);
    expect(rule?.style.padding).toBe('8px 12px');
    expect(rule?.style.overflowWrap).toBe('anywhere');
    expect(rule?.style.borderRadius).toBe('var(--dsw-radius-sm, 8px)');
    expect(rule?.style.background).toBe('var(--dsw-alias-tooltip-bg, var(--dsh-ui-tooltip-bg))');
    expect(rule?.style.color).toBe('var(--dsw-alias-tooltip-label, var(--dsh-ui-tooltip-label))');
});

it('provides the DSH tooltip palette even without shell variables', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(buildThemeRules(['.demo']));
    const colors = Array.from(sheet.cssRules).flatMap(rule =>
        rule instanceof CSSStyleRule
            ? [
                  [
                      rule.selectorText,
                      rule.style.getPropertyValue('--dsh-ui-tooltip-bg'),
                      rule.style.getPropertyValue('--dsh-ui-tooltip-label')
                  ]
              ]
            : []
    );
    expect(colors).toContainEqual(['.demo', '#43454a', '#fff']);
    expect(colors).toContainEqual(['.demo[data-theme="light"]', '#2c2c2e', '#fff']);
});

it.each([
    { width: 320, height: 640, x: 213, y: 34, panel: 296, left: 12, top: 62 },
    { width: 1024, height: 768, x: 917, y: 320, panel: 300, left: 712, top: 216 },
    { width: 1920, height: 1080, x: 942, y: 400, panel: 300, left: 810, top: 296 }
])('places the measured Hub label at $width x $height on hover', ({ width, height, x, y, panel, left, top }) => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.matches(`.${styles['dsh-tooltip-content']}`) ? new DOMRect(0, 0, panel, 96) : new DOMRect(x, y, 36, 20);
    });
    view.render(longLabel);
    act(() => {
        view.host.querySelector('button')?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    const tip = view.host.querySelector<HTMLElement>(`.${styles['dsh-tooltip-content']}`);
    expect(tip?.parentElement).toBe(view.host);
    expect(tip?.textContent).toBe(longLabel);
    expect(tip?.style.left).toBe(`${left}px`);
    expect(tip?.style.top).toBe(`${top}px`);
});

it.each([
    { width: 1024, side: undefined, left: 312, top: 553 },
    { width: 1024, side: 'right' as const, left: 374, top: 595 },
    { width: 390, side: 'right' as const, left: 306, top: 637 }
])('keeps the icon hint out of the action row at $width with side $side', ({ width, side, left, top }) => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', 800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.matches(`.${styles['dsh-tooltip-content']}`) ? new DOMRect(0, 0, 72, 36) : new DOMRect(332, 597, 32, 32);
    });
    act(() =>
        view.root.render(
            <IconButton tooltip="Delete" {...(side ? { tooltipSide: side } : {})}>
                ×
            </IconButton>
        )
    );
    act(() => view.host.querySelector('button')?.focus());
    const tip = view.host.querySelector<HTMLElement>(`.${styles['dsh-tooltip-content']}`);
    expect(tip?.style.left).toBe(`${left}px`);
    expect(tip?.style.top).toBe(`${top}px`);
});

it('tracks keyboard focus, translated content, nested scrolling and resize until blur', () => {
    let anchor = new DOMRect(180, 200, 36, 20);
    let box = new DOMRect(0, 0, 80, 36);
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
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.matches(`.${styles['dsh-tooltip-content']}`) ? box : anchor;
    });
    view.render('Settings');
    const button = view.host.querySelector('button');
    act(() => button?.focus());
    const tip = view.host.querySelector<HTMLElement>(`.${styles['dsh-tooltip-content']}`);
    expect(tip?.style.left).toBe('226px');
    box = new DOMRect(0, 0, 300, 96);
    view.render(longLabel);
    act(() => resize());
    expect(tip?.textContent).toBe(longLabel);
    expect(tip?.style.top).toBe('96px');
    anchor = new DOMRect(180, 32, 36, 20);
    act(() => {
        view.host.firstElementChild?.dispatchEvent(new Event('scroll'));
    });
    expect(tip?.style.top).toBe('60px');
    vi.stubGlobal('innerWidth', 320);
    box = new DOMRect(0, 0, 296, 116);
    view.render('a'.repeat(160));
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
    expect(tip?.textContent).toBe('a'.repeat(160));
    expect(tip?.style.left).toBe('12px');
    act(() => button?.blur());
    expect(tip?.isConnected).toBe(false);
    expect(disconnect).toHaveBeenCalled();
});
