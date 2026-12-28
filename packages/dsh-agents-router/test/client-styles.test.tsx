// @vitest-environment jsdom

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { buildCoreThemeStyles, type DshThemeProps, TestId } from '@kalex/dsh-core';
import React, { act, type ComponentType } from 'react';
import * as jsx from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { CoreControl } from '../demo/src/CoreControl.tsx';
import { request } from '../demo/src/data/api.ts';
import router from '../src/client/app/routerStyles.module.scss';
import settings from '../src/client/features/global-settings/settingsStyles.module.scss';
import { PREFIX } from '../src/shared/constants/constants.ts';

interface Entry {
    factory(load: (id: string) => object): { apply(context: object): void };
}

async function loadView() {
    const source = await readFile(resolve(import.meta.dirname, '../lib/client.js'), 'utf8');
    const modules = new Map<string, object>([
        ['react', React],
        ['react-dom', ReactDOM],
        ['react/jsx-runtime', jsx]
    ]);
    let view: ComponentType<DshThemeProps & { sessionId: string; t: (key: string) => string }> | undefined;
    const load = (entry: Entry) => {
        const client = entry.factory(id => {
            const dependency = modules.get(id);
            if (!dependency) throw new Error(`Unexpected dependency: ${id}`);
            return dependency;
        });
        client.apply({
            effect: () => {},
            locale: { bind: () => (key: string) => key, getSnapshot: () => ({ active: 'en' }) },
            slots: {
                inject: (slot: string, register: () => void) => {
                    if (slot === 'conversation.view') register();
                },
                register: (_options: object, component: typeof view) => {
                    view = component;
                }
            }
        });
    };
    vi.stubGlobal('__ModuleLoader__', { load });
    runInNewContext(source, {
        window,
        document,
        MutationObserver,
        HTMLElement,
        getComputedStyle,
        AbortController,
        queueMicrotask,
        setInterval,
        clearInterval,
        setTimeout,
        clearTimeout,
        fetch: async (url: string, options: RequestInit) => {
            const target = new URL(url, 'https://fixture.invalid/base/');
            if (!target.pathname.startsWith(`/base${PREFIX}/`)) throw new Error('Router URL lost the base path');
            return Response.json(await request(target.pathname.slice(`/base${PREFIX}`.length) + target.search, options));
        }
    });
    if (!view) throw new Error('Missing Router slot');
    return view;
}

function rules(css: string) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const collect = (list: CSSRuleList): CSSStyleRule[] =>
        Array.from(list).flatMap(rule => {
            if (rule instanceof CSSStyleRule) return [rule];
            return rule instanceof CSSGroupingRule ? collect(rule.cssRules) : [];
        });
    return collect(sheet.cssRules);
}

test('released stylesheet matches Router markup without adding selectors on Core controls', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
        const View = await loadView();
        const show = (colorScheme: 'dark' | 'light') =>
            act(async () =>
                root.render(
                    <>
                        <CoreControl />
                        <View sessionId="test" t={key => key} useTheme={select => select({ active: { colorScheme } })} />
                    </>
                )
            );
        await show('light');
        const mounted = container.querySelector('main.ar-root');
        expect(mounted?.getAttribute('data-theme')).toBe('light');
        await show('dark');
        expect(container.querySelector('main.ar-root')).toBe(mounted);
        expect(mounted?.getAttribute('data-theme')).toBe('dark');
        const click = async (label: string) => {
            const button = [...container.querySelectorAll('button')].find(node => node.textContent === label);
            if (!button) throw new Error(`Missing button: ${label}`);
            await act(async () => button.click());
        };
        const gear = container.querySelector<HTMLButtonElement>(`.${router.settingsAction}`);
        if (!gear) throw new Error('Missing router settings gear');
        await act(async () => gear.click());
        await click('Диалог Core');
        const control = container.querySelector('[aria-label="Контроль Core"]');
        const main = container.querySelector('main.ar-root[data-theme]');
        if (!control || !main) throw new Error('Missing rendered roots');
        for (const id of [TestId.Common.ModalCard, TestId.Common.TabsList, TestId.Common.Switch]) {
            expect(control.querySelector(`[data-testid="${id}"]`)).toBeTruthy();
        }
        // Общий CSS Core поставляется и вместе с Router. Сравниваем с ним, а не с пустым списком.
        const matching = (list: CSSStyleRule[]) =>
            list
                .filter(rule => control.matches(rule.selectorText) || control.querySelector(rule.selectorText))
                .map(rule => rule.selectorText)
                .toSorted();
        const core = matching(rules(buildCoreThemeStyles()));
        expect(core.length).toBeGreaterThan(0);
        expect(main.querySelector('style')).toBeNull();
        const list = rules(await readFile(resolve(import.meta.dirname, '../lib/dsh-agents-router.css'), 'utf8'));
        expect(matching(list)).toEqual(core);
        expect(list.some(rule => rule.style.getPropertyValue('--dsh-ui-accent') && main.matches(rule.selectorText))).toBe(true);
        const declarations = (selector: string) => {
            const element = container.querySelector(selector);
            if (!element || !main.contains(element)) throw new Error(`Missing Router element: ${selector}`);
            const rule = list.find(item => item.selectorText.split(', ').includes(selector) && element.matches(item.selectorText));
            if (!rule) throw new Error(`Missing style: ${selector}`);
            return rule.style;
        };
        const tabs = declarations(`.${router.tabs}`);
        expect(tabs.display).toBe('inline-flex');
        expect(tabs.width).toBe('max-content');
        expect(tabs.maxWidth).toBe('100%');
        expect(tabs.padding).toBe('5px 6px');
        expect(declarations(`.${router.tabs} button.${router.selected}`).borderColor).toBe('var(--ar-border)');
        expect(declarations(`.${router.root}`).getPropertyValue('--ar-bg')).toContain('--dsh-ui-');
        const modal = main.querySelector(`[data-testid="${TestId.Common.ModalCard}"]`);
        expect(modal?.classList.contains(settings.dialog ?? '')).toBe(true);
        expect(modal?.querySelector(`[data-testid="${TestId.Common.ModalClose}"]`)).toBeTruthy();
        expect(modal?.querySelectorAll(`form [data-testid="${TestId.Common.Button}"]`)).toHaveLength(2);
        expect(declarations(`.${settings.fields}`).borderRadius).toBe('9px');
        expect(declarations(`.${settings.row}`).padding).toBe('13px 15px');
        expect(declarations(`.${settings.row} .${settings.select}`).width).toBe('clamp(148px, 38%, 310px)');
    } finally {
        await act(async () => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
    }
});
