// @vitest-environment jsdom
import { resolve } from 'node:path';
import { compile } from 'sass';
import { expect, it } from 'vitest';

it('keeps the tighter models footer padding out of editor rows', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(compile(resolve(import.meta.dirname, '../src/client/app/proxyStyles.module.scss')).css);
    const row = document.createElement('div');
    for (const [name, padding] of [
        ['footerRow', '10px 14px'],
        ['row', '13px 15px']
    ] as const) {
        row.className = name;
        expect(
            Array.from(sheet.cssRules).flatMap(rule =>
                rule instanceof CSSStyleRule && rule.style.padding && row.matches(rule.selectorText) ? [rule.style.padding] : []
            )
        ).toEqual([padding]);
    }
});

it('scopes the themed keyboard outline to Proxy controls and leaves neighboring buttons alone', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(compile(resolve(import.meta.dirname, '../src/client/app/proxyStyles.module.scss')).css);
    const rules = Array.from(sheet.cssRules).filter(
        (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText.includes(':focus-visible')
    );
    const root = document.createElement('div');
    const button = document.createElement('button');
    const input = document.createElement('input');
    const list = document.createElement('div');
    list.className = 'providerList';
    list.tabIndex = 0;
    root.append(button, input, list);
    const outlines = (control: HTMLElement) => {
        control.focus();
        return rules.filter(rule => control.matches(rule.selectorText)).map(rule => [rule.style.outline, rule.style.outlineOffset]);
    };
    const ring = ['2px solid var(--dsh-ui-info)', '2px'];
    document.body.append(root);
    try {
        expect(outlines(button)).toHaveLength(0);
        expect(outlines(input)).toHaveLength(0);
        expect(outlines(list)).toContainEqual(ring);
        for (const scope of ['modal', 'confirm', 'providerList']) {
            root.className = scope;
            const padding = Array.from(sheet.cssRules).flatMap(rule =>
                rule instanceof CSSStyleRule && root.matches(rule.selectorText) ? [rule.style.scrollPaddingBlock] : []
            );
            expect(padding, scope).toContain('8px');
        }
        for (const scope of ['settings', 'modal', 'confirm', 'footerRow', 'cardBar', 'tools']) {
            root.className = scope;
            expect(outlines(button), scope).toContainEqual(ring);
            expect(outlines(input), scope).toContainEqual(ring);
        }
    } finally {
        root.remove();
    }
});
