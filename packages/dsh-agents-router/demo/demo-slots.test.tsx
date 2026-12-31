// @vitest-environment jsdom

import type { DshLocaleCode, DshLocalizedClientContext, DshSlotRegistrationOptions } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_PROJECT_SETTINGS } from '../src/shared/constants/constants.ts';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';

const transport = '../src/client/utils/api.ts';

beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected network request')));
    vi.doMock(transport, () => import('./src/data/api.ts'));
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock(transport);
    vi.resetModules();
    vi.unstubAllGlobals();
});

describe('Router slot registration', () => {
    test('each DSH owner installs one localized entry and releases it on collapse', async () => {
        const { registerRouterSlots } = await import('../src/client/app/registerRouterSlots.tsx');
        const entries = new Set<DshSlotRegistrationOptions>();
        const disposers = new Map<string, () => void>();
        const slots: DshLocalizedClientContext['slots'] = {
            inject(name, setup) {
                const dispose = setup();
                disposers.set(name, dispose);
                return dispose;
            },
            register(options: DshSlotRegistrationOptions) {
                entries.add(options);
                return () => entries.delete(options);
            }
        };
        let locale: DshLocaleCode = 'ru';

        registerRouterSlots(
            slots,
            () => locale,
            () => locales[locale].router
        );

        const common = { order: 30, locale: 'dsh-agents-router-client' };
        expect([...entries]).toEqual([
            { ...common, name: 'conversation.view', id: 'agents-router', label: expect.any(Function) },
            { ...common, name: 'plugins.detail.actions', id: 'agents-router-settings-action' },
            { ...common, name: 'plugins.bundle.config', key: '@kalex/dsh-agents-router', id: 'agents-router-global-settings' }
        ]);
        const [conversation, action] = entries;
        const label = conversation?.label;
        if (typeof label !== 'function') throw new Error('Missing Router label');
        expect(label()).toBe(locales.ru.router);
        locale = 'en';
        expect(label()).toBe(locales.en.router);
        disposers.get('plugins.bundle.config')?.();
        expect([...entries]).toEqual([conversation, action]);
        disposers.get('plugins.detail.actions')?.();
        expect([...entries]).toEqual([conversation]);
        disposers.get('conversation.view')?.();
        expect(entries.size).toBe(0);
    });
});

describe('Router demo integration', () => {
    test('standalone entries keep one mounted editor and session across language and theme changes', async () => {
        const registration = await import('../src/client/app/registerRouterSlots.tsx');
        const register = vi.spyOn(registration, 'registerRouterSlots');
        const { routerApi } = await import('../src/client/features/router/services/routerApi.ts');
        const load = vi.spyOn(routerApi, 'loadState');
        const { SettingsDemo } = await import('./src/SettingsDemo.tsx');
        const { RouterDemo } = await import('./src/RouterDemo.tsx');
        const container = document.createElement('div');
        document.body.append(container);
        const root = createRoot(container);
        const previousTheme = document.documentElement.dataset.theme;
        const render = (locale: DshLocaleCode, theme: string) =>
            act(async () => {
                document.documentElement.dataset.theme = theme;
                root.render(
                    <>
                        <SettingsDemo locale={locale} />
                        <RouterDemo locale={locale} />
                    </>
                );
            });
        try {
            await render('ru', 'light');
            const page = container.querySelector('[data-slot="plugins.bundle.config"] form');
            const action = container.querySelector('[data-slot="plugins.detail.actions"] button');
            const router = container.querySelector('main');
            expect(page?.textContent).toContain(locales.ru.theme);
            expect(action?.getAttribute('aria-label')).toBe(locales.ru.settingsAction);
            expect(router?.textContent).toContain(DEFAULT_PROJECT_SETTINGS.tokenBudget.toLocaleString('ru'));
            expect(router?.dataset.theme).toBe('light');
            const submit = page?.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (!submit) throw new Error('Missing settings submit button');
            await act(async () => submit.click());
            expect(submit.textContent).toBe('Сохранено');

            await render('en', 'dark');
            expect(submit.textContent).toBe('Saved');
            expect(container.querySelectorAll('#agents-router-global-settings')).toHaveLength(1);
            expect(page?.textContent).toContain(locales.en.theme);
            expect(action?.getAttribute('aria-label')).toBe(locales.en.settingsAction);
            expect(router?.textContent).toContain(DEFAULT_PROJECT_SETTINGS.tokenBudget.toLocaleString('en'));
            expect(router?.dataset.theme).toBe('dark');
            expect(page?.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
            expect(action?.closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
            expect(load).toHaveBeenCalledExactlyOnceWith('demo', expect.any(AbortSignal));
            expect(register).toHaveBeenCalledTimes(1);
            expect(fetch).not.toHaveBeenCalled();
        } finally {
            await act(async () => root.unmount());
            container.remove();
            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
        }
    });
});
