// @vitest-environment jsdom

import { NotificationHost, TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import styles from '../src/client/features/global-settings/settingsStyles.module.scss';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';

const labels = locales.ru;
const transport = '../src/client/utils/api.ts';

afterEach(() => {
    history.replaceState(null, '', '/');
    vi.doUnmock(transport);
    vi.resetModules();
    vi.unstubAllGlobals();
});

function clickButton(container: HTMLElement, text: string) {
    const button = [...container.querySelectorAll('button')].find(element => element.textContent?.trim().startsWith(text));
    if (!button) throw new Error(`Missing button: ${text}`);
    return act(async () => button.click());
}

test('Router demo integration: all four tabs and settings work without a DSH session', async () => {
    history.replaceState(null, '', '/?mode=router&example=logging');
    const network = vi.fn().mockRejectedValue(new Error('Unexpected network request'));
    vi.stubGlobal('fetch', network);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // При isolate: false другой тест мог загрузить RouterView с настоящим API.
    vi.resetModules();
    vi.doMock(transport, () => import('./src/data/api.ts'));
    const { RouterDemo } = await import('./src/RouterDemo.tsx');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
        await act(async () =>
            root.render(
                <>
                    <RouterDemo />
                    <NotificationHost locale="ru" />
                </>
            )
        );
        expect(container.textContent).toContain(labels.contextStructure);
        await clickButton(container, labels.catalog);
        const filter = container.querySelector<HTMLInputElement>(`input[placeholder="${labels.filterRules}"]`);
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (!filter || !setValue) throw new Error('Missing rule filter');
        expect(container.querySelectorAll('details').length).toBeGreaterThan(1);
        await act(async () => {
            setValue.call(filter, 'keyboard');
            filter.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(container.querySelectorAll('details pre')).toHaveLength(1);
        await clickButton(container, '+ ещё 1');
        expect(container.querySelector('footer')?.textContent).toContain('src/ui/Dialog.module.scss');
        await act(async () => container.querySelector('summary')?.click());
        expect(container.querySelector('details[open] pre')?.textContent).toContain('После закрытия диалога');
        const file = container.querySelector<HTMLAnchorElement>('details[open] a');
        if (!file) throw new Error('Missing file link');
        await act(async () => file.click());
        const preview = `[data-testid="${TestId.Common.ModalCard}"]`;
        expect(container.querySelector(`${preview} code`)?.textContent).toBe('/demo/atlas/agents/front/rules/keyboard.md');
        await act(async () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        });
        expect(container.querySelector(preview)).toBeNull();
        await clickButton(container, labels.diagnostics);
        expect(container.textContent).toContain(labels.inspect);
        await clickButton(container, labels.auditProject);
        expect(container.textContent).toContain(labels.projectSettings);
        expect(container.querySelector('pre')?.textContent).toContain('workset.add src/ui/Dialog.tsx');
        await clickButton(container, labels.memory);
        const gear = container.querySelector<HTMLButtonElement>(`.${styles.gear}`);
        if (!gear) throw new Error('Missing Router settings gear');
        await act(async () => gear.focus());
        await act(async () => gear.click());
        const card = container.querySelector<HTMLElement>('#agents-router-global-settings');
        if (!card) throw new Error('Missing settings');
        expect(card.textContent).toContain(labels.theme);
        await clickButton(card, labels.resetDefaults);
        await clickButton(card, labels.save);
        expect(container.querySelector(preview)).toBeNull();
        expect(document.activeElement).toBe(gear);
        expect(container.querySelector('aside[data-queued]')).toBeNull();
        expect(network).not.toHaveBeenCalled();
    } finally {
        await act(async () => root.unmount());
        container.remove();
    }
});
