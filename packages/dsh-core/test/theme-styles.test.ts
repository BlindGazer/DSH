import { readFileSync } from 'node:fs';
import { preprocessCSS, resolveConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { darkThemeTokens, ensureCoreStyles, registerDshTheme } from '../src/index.ts';

interface FakeStyleElement {
    id: string;
    textContent: string;
}

interface FakeDocument {
    readonly head: {
        appendChild: (element: FakeStyleElement) => void;
    };
    createElement: (tagName: string) => FakeStyleElement;
    getElementById: (id: string) => FakeStyleElement | undefined;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('@kalex/dsh-core injected theme styles', () => {
    it('matches native DSH surfaces and progress colors without a tooltip arrow', () => {
        const styles = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        expect(styles).toContain('var(--dsw-specific-menu, var(--dsh-ui-bg-modal))');
        expect(styles).toContain('var(--dsw-radius-lg, 12px)');
        expect(styles).toContain('var(--dsw-alias-label-tertiary)');
        expect(styles).toContain('var(--dsw-alias-border-l3)');
        expect(styles).toMatch(/\.dsh-input\s*\{[^}]*box-sizing: border-box/);
        expect(styles).toContain('.dsh-checkbox:focus-visible');
        expect(styles).not.toContain('.dsh-core-root input[type="checkbox"]');
        expect(styles).toContain('accent-color: var(--dsw-alias-brand-primary)');
        expect(styles).toContain('position-try-fallbacks');
        expect(styles).not.toContain('.dsh-tooltip-content::after');
    });

    it('styles switch state through data-checked', () => {
        const styles = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        expect(styles).toContain('.dsh-switch[data-checked="true"]');
        expect(styles).toContain('.dsh-switch[data-checked="true"] span');
        expect(styles).not.toContain('.ar-settings-switch');
    });

    it('styles collection add actions with native DSH tokens and interaction states', () => {
        const styles = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        expect(styles).toMatch(/\.dsh-btn\.dsh-collection-add-btn\s*\{[^}]*min-height: 44px/);
        expect(styles).toContain('border: 1px dashed var(--dsw-alias-border-l3, var(--dsh-ui-border-strong))');
        expect(styles).toContain('border-radius: var(--dsw-radius-lg, 12px)');
        expect(styles).toContain('color: var(--dsw-alias-label-primary, var(--dsh-ui-text))');
        expect(styles).toContain('.dsh-collection-add-btn:hover:not(:disabled)');
        expect(styles).toContain('.dsh-collection-add-btn:active:not(:disabled)');
        expect(styles).toContain('.dsh-collection-add-btn:focus-visible');
        expect(styles).toContain('.dsh-collection-add-btn:disabled');
    });

    it('styles responsive radio cards with selected, focus and disabled states', () => {
        const styles = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        expect(styles).toContain('minmax(min(100%, 220px), 1fr)');
        expect(styles).toContain('.dsh-radio-card:has(input:checked)');
        expect(styles).toContain('.dsh-radio-card:has(input:focus-visible)');
        expect(styles).toContain('.dsh-radio-card:has(input:disabled)');
        expect(styles).toMatch(/\.dsh-radio-card\s*\{[^}]*min-height: 44px/);
        expect(styles).toContain('outline: 2px solid var(--dsh-ui-focus-ring)');
    });

    it('reserves an independent row for queued notices and constrains each surface to its share of the viewport', () => {
        const styles = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        expect(styles).toContain('.dsh-modal-backdrop:has(> .dsh-modal-notifications:not(:empty))');
        expect(styles).toContain('.dsh-modal-backdrop:has(> .dsh-modal-notifications[data-dsh-notice-pending])');
        expect(styles).toContain('&:empty:not([data-dsh-notice-pending])');
        expect(styles).toContain('grid-template: minmax(0, 1fr) auto / minmax(0, 1fr)');
        expect(styles).toMatch(/\.dsh-modal-backdrop:has\([^{]+\{[^}]*gap: 28px;/);
        expect(styles).toMatch(/> \.dsh-modal-card\s*\{[^}]*max-height: 100%;[^}]*overflow: auto;/);
        expect(styles).toContain('height: var(--dsh-notice-height, 0px)');
        expect(styles).toMatch(
            /\[data-dsh-notice-pending\] > &\[data-inline\]\s*\{\s*max-height: min\(40dvh, var\(--dsh-notice-height\)\)/
        );
        expect(styles).toMatch(
            /\[data-dsh-notice-pending\] &:not\(\[data-inline\]\)\s*\{\s*max-height: min\(40dvh, var\(--dsh-notice-space\) - 28px\)/
        );
        expect(styles).toContain('inset: auto 16px 16px auto');
        expect(styles).not.toContain('[data-top]');
        expect(styles).toContain('bottom: calc(100% + 12px)');
        expect(styles).toContain('width: min(408px, 100% - 32px)');
        expect(styles).toContain('padding: 7px 7px 13px 14px');
    });

    it('keeps the shared spinner circular, neutral and fixed-size inside native DSH surfaces', () => {
        const source = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        const spinner = /\.dsh-spinner\s*\{([^}]+)\}/.exec(source)?.[1] ?? '';
        expect(spinner).toContain('corner-shape: round');
        expect(spinner).toContain('border-radius: 50%');
        expect(spinner).toContain('box-sizing: border-box');
        expect(spinner).toContain('flex-shrink: 0');
        expect(spinner).toContain('width: 20px');
        expect(spinner).toContain('height: 20px');
        expect(spinner).toContain('var(--dsw-alias-border-l2, var(--dsh-ui-border-strong))');
        expect(spinner).toContain('var(--dsw-alias-label-tertiary, var(--dsh-ui-muted))');
        expect(spinner).not.toContain('accent');
        expect(spinner).toContain('animation: dsh-spin 0.8s linear infinite');
    });

    it('scopes component selectors and binds animations to their local keyframes', async () => {
        const source = readFileSync(new URL('../src/theme/coreStyles.module.scss', import.meta.url), 'utf8');
        const config = await resolveConfig({ configFile: false }, 'build');
        const { code: css, modules } = await preprocessCSS(source, 'coreStyles.module.scss', config);
        for (const name of ['dsh-btn', 'dsh-modal-card', 'dsh-select-trigger', 'dsh-checkbox', 'dsh-notification']) {
            const local = modules?.[name];
            expect(local).toBeTruthy();
            expect(css).toContain(`.${local}`);
        }
        expect(css).not.toMatch(/\.(?:dsh-|ar-|active\b)/);
        for (const name of ['dsh-spin', 'dsh-pulse']) {
            const local = modules?.[name];
            expect(local).toBeTruthy();
            expect(local).not.toBe(name);
            expect(css).toContain(`@keyframes ${local}`);
            expect(css).toContain(`animation: ${local} `);
        }
    });

    it('refreshes already injected CSS when a registered theme changes', () => {
        const elements = new Map<string, FakeStyleElement>();
        const fakeDocument: FakeDocument = {
            head: {
                appendChild: element => elements.set(element.id, element)
            },
            createElement: () => ({ id: '', textContent: '' }),
            getElementById: id => elements.get(id)
        };
        vi.stubGlobal('document', fakeDocument);
        const styleId = 'theme-refresh-test-styles';
        const themeId = 'theme-refresh-test';

        ensureCoreStyles(styleId, '.local-style { color: red; }');
        const injectedStyle = elements.get(styleId);
        expect(injectedStyle?.textContent).toContain('.local-style { color: red; }');

        registerDshTheme({ id: themeId, baseMode: 'dark', tokens: { ...darkThemeTokens, accent: '#a855f7' } });

        expect(injectedStyle?.textContent).toContain(`[data-theme="${themeId}"]`);
        expect(injectedStyle?.textContent).toContain('--dsh-ui-accent:#a855f7');
        expect(injectedStyle?.textContent).toContain('.local-style { color: red; }');
    });
});
