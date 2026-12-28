import type { DshLocaleSnapshot, DshLocalizedSlotProps, DshSlotRegistrationOptions, DshThemeProps } from '@kalex/dsh-core';
import { createElement, type FunctionComponent } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { apply } from '../src/client/app/index.tsx';
import { proxyStore } from '../src/client/app/proxyStore.ts';

const originalSnapshot = proxyStore.snapshot;

afterEach(() => {
    proxyStore.publish(originalSnapshot);
    vi.unstubAllGlobals();
});

it('follows the shell instead of the former plugin setting without touching profiles or routes', async () => {
    const formerKey = '@kalex/dsh-proxy-provider/interface-language';
    const stored = new Map([[formerKey, 'ru']]);
    const getItem = vi.fn((key: string) => stored.get(key) ?? null);
    const setItem = vi.fn((key: string, value: string) => stored.set(key, value));
    const removeItem = vi.fn((key: string) => stored.delete(key));
    vi.stubGlobal('localStorage', { getItem, setItem, removeItem });

    const profiles = [
        {
            id: 'test-proxy',
            name: 'Test Proxy',
            protocol: 'http',
            host: 'example.test',
            port: 8080,
            ignoreSslErrors: false,
            auth: { enabled: false, hasCredentials: false, usernameMask: '' }
        }
    ];
    const providerBindings = { deepseek: 'test-proxy' };
    const routes = { 'api.deepseek.com': 'test-proxy' };
    const config = { ...originalSnapshot.config, profiles, providerBindings };
    const fetchState = vi.fn(async (url: string) =>
        Response.json(url.endsWith('/state') ? { ok: true, config, providers: [], conflicts: [], routes } : { ok: false })
    );
    vi.stubGlobal('fetch', fetchState);

    let snapshot: DshLocaleSnapshot = { active: 'en', revision: 0 };
    const effects: Array<() => void> = [];
    const listeners = new Set<() => void>();
    const dictionaries = new Map<string, Readonly<Record<string, string>>>();
    const slots: DshSlotRegistrationOptions[] = [];
    const translate = (key: string) => dictionaries.get(snapshot.active)?.[key] ?? key;
    interface PageProps extends DshLocalizedSlotProps, DshThemeProps {
        view: 'page' | 'summary';
    }
    let Page: FunctionComponent<PageProps> | undefined;

    try {
        apply({
            effect: setup => effects.push(setup()),
            modelDirectories: { readCatalog: async () => ({ status: 'ready', value: { routableProviders: [] } }) },
            remote: { $on: () => () => {} },
            on: () => () => {},
            locale: {
                register: (_namespace, locale, dictionary) => {
                    dictionaries.set(locale, dictionary);
                    return () => dictionaries.delete(locale);
                },
                bind: () => translate,
                subscribe: listener => {
                    listeners.add(listener);
                    return () => listeners.delete(listener);
                },
                getLocale: () => snapshot,
                getSnapshot: () => snapshot
            },
            slots: {
                inject: (_name, register) => {
                    const cleanup = register();
                    effects.push(cleanup);
                    return cleanup;
                },
                register: <Props,>(options: DshSlotRegistrationOptions, component: FunctionComponent<Props>) => {
                    slots.push(options);
                    if (options.name === 'plugins.bundle.config') Page = component as typeof Page;
                    return () => {};
                }
            }
        });
        await vi.waitFor(() => expect(proxyStore.snapshot.config.profiles).toEqual(profiles));
        const SettingsPage = Page;
        if (!SettingsPage) throw new Error('Missing Proxy settings page');
        const renderPage = () =>
            renderToString(
                createElement(SettingsPage, {
                    useTheme: select => select({ active: { colorScheme: 'light' } }),
                    view: 'page',
                    t: key => translate(key)
                })
            );

        const registered = [...slots];
        expect(
            slots.filter(slot => slot.name === 'plugins.detail.actions' || slot.id === 'dsh-proxy-provider-settings-action')
        ).toHaveLength(0);
        expect(slots.filter(slot => slot.name === 'shell.overlay')).toHaveLength(1);
        expect(slots.filter(slot => slot.name === 'settings.models.footer')).toHaveLength(1);
        const footerLabel = slots.find(slot => slot.name === 'settings.models.footer')?.label;
        if (typeof footerLabel !== 'function') throw new Error('Missing localized footer label');
        expect(listeners.size).toBe(0);
        expect(slots.filter(slot => slot.name === 'plugins.bundle.config').map(slot => slot.key)).toEqual(['@kalex/dsh-proxy-provider']);
        expect(footerLabel()).toBe('Proxy settings');
        expect(renderPage()).toContain('Proxy settings');
        expect(renderPage()).toContain('Test Proxy');
        expect(renderPage()).not.toContain('Interface language');

        snapshot = { active: 'ru', revision: 1 };
        for (const listener of listeners) listener();
        expect(footerLabel()).toBe('Настройки прокси');
        expect(renderPage()).toContain('Настройки прокси');
        expect(renderPage()).not.toContain('Язык интерфейса');

        snapshot = { active: 'en', revision: 2 };
        for (const listener of listeners) listener();
        expect(renderPage()).toContain('Proxy settings');
        expect(slots).toEqual(registered);
        expect(proxyStore.snapshot.config.profiles).toEqual(profiles);
        expect(proxyStore.snapshot.config.providerBindings).toEqual(providerBindings);
        expect(proxyStore.snapshot.routes).toEqual(routes);
        expect(fetchState.mock.calls.map(([url]) => new URL(url, 'https://shell.test/nested/').pathname)).toEqual([
            '/nested/api/dsh-proxy-provider/state'
        ]);
        expect(getItem).not.toHaveBeenCalled();
        expect(setItem).not.toHaveBeenCalled();
        expect(removeItem).not.toHaveBeenCalled();
        expect(stored.get(formerKey)).toBe('ru');
    } finally {
        for (const dispose of effects.toReversed()) dispose();
    }
    expect(listeners.size).toBe(0);
    expect(dictionaries.size).toBe(0);
});
