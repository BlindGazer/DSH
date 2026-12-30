// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { TestId } from '../src/index.ts';

const demoStyles = './src/dsh-github-styles.css?inline';

afterEach(() => {
    vi.doUnmock(demoStyles);
    vi.resetModules();
    vi.unstubAllGlobals();
});

it('translates tabs, examples, controls and both open dialogs without resetting state', async () => {
    // Штатные стили демо скачиваются только при его запуске, не для тестов.
    vi.doMock(demoStyles, () => ({ default: '' }));
    const { ComponentGallery } = await import('./src/main.tsx');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const click = (selector: string) => {
        const target = host.querySelector<HTMLButtonElement>(selector);
        if (!target) throw new Error(`Missing ${selector}`);
        act(() => target.click());
    };
    const language = 'header button:first-child';
    const modal = `[data-testid="${TestId.Common.ModalCard}"]`;
    const tabs = `[data-testid="${TestId.Common.TabsList}"]`;
    try {
        act(() => root.render(<ComponentGallery />));
        const composer = host.querySelector<HTMLInputElement>('#core-demo-message');
        if (!composer) throw new Error('Missing chat field');
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(composer, 'Draft');
            composer.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(host.querySelector(tabs)?.textContent).toBe('КомпонентыСостояния');
        click(language);
        expect(host.querySelector(tabs)?.textContent).toBe('ComponentsStates');
        expect(host.querySelector('.gallery-grid')?.textContent).not.toMatch(/[А-Яа-яЁё]/);
        expect(host.querySelector<HTMLInputElement>('#demo-name')?.value).toBe('Sample value');
        click('.gallery-grid button');
        expect(host.querySelector(modal)?.textContent).toContain('Modal demo');
        click(language);
        expect(host.querySelector(modal)?.textContent).toContain('Демо модального окна');
        click(`[data-testid="${TestId.Common.ModalClose}"]`);
        click(`${tabs} button:last-child`);
        expect(host.querySelector('.gallery-grid')?.textContent).toContain('Удалить');
        click('section > .row:nth-of-type(2) button:last-child');
        click(`${modal} button:not([data-testid="${TestId.Common.ModalClose}"])`);
        expect(host.querySelector(modal)?.textContent).toContain('Notification in a dialog');
        expect(host.querySelector('#core-demo-message')).toBe(composer);
        expect(composer.value).toBe('Draft');
        expect(composer.labels?.[0]?.textContent).toBe('Chat message');
        expect(host.querySelector('.gallery-grid')?.textContent).toContain('Delete');
        expect(host.querySelector('.gallery-grid')?.textContent).not.toMatch(/[А-Яа-яЁё]/);
    } finally {
        act(() => root.unmount());
        host.remove();
    }
});
