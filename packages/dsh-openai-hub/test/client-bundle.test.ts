// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { DshLocalizedSlotProps, DshSlotRegistrationOptions, DshThemeProps, DshTranslate } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import manifest from '../package.json' with { type: 'json' };
import type { OpenAIHubWireRemote } from '../src/client/features/settings/remoteBoundary.ts';
import type { OpenAICodexSnapshot, TYPERT_REMOTE } from '../src/shared/remote.ts';
import { isolateHubDocument } from './isolateHubDocument.ts';

beforeEach(isolateHubDocument);

const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });

const modules = { react: React, 'react-dom': ReactDOM, 'react/jsx-runtime': jsxRuntime };

function resolveRuntime(name: string) {
    if (name === 'react' || name === 'react-dom' || name === 'react/jsx-runtime') return modules[name];
    throw new Error(`Unexpected runtime import: ${name}`);
}

interface SlotOptions extends DshSlotRegistrationOptions {
    readonly locale: string;
}

interface SlotProps extends DshThemeProps, DshLocalizedSlotProps {
    readonly sessionId?: string;
    readonly view?: 'page';
}

const useTheme: DshThemeProps['useTheme'] = select => select({ active: { colorScheme: 'light' } });

function loadBundle({ autoRefreshLimits = false, loggedIn = true } = {}) {
    const registrations = new Map<string, { options: SlotOptions; component: React.ComponentType<SlotProps> }>();
    const dictionaries = new Map<string, Readonly<Record<string, string>>>();
    const disposers: (() => void)[] = [];
    let active = 'en';
    const bind =
        (namespace: string): DshTranslate =>
        (key, params) => {
            const message = dictionaries.get(`${namespace}:${active}`)?.[key] ?? dictionaries.get(`${namespace}:en`)?.[key] ?? key;
            return message.replace(/\{(\w+)\}/g, (match, name: string) => String(params?.[name] ?? match));
        };
    const resetAt = Date.UTC(2030, 2, 23, 14, 35);
    const expiresAt = Date.UTC(2030, 4, 30, 11, 45);
    const snapshot: OpenAICodexSnapshot = {
        accounts: [
            {
                accountLabel: 'work',
                authMethod: 'device-code',
                autoRefreshLimits,
                loggedIn,
                resetScope: crypto.randomUUID(),
                expiresAt: 0,
                models: [{ id: 'model', name: 'Model', enabled: true }],
                catalogStatus: 'ready',
                catalogError: '',
                usageStatus: 'ready',
                usageLimited: false,
                usageLimits: [{ name: 'Codex', usedPercent: 10, windowSeconds: 18000, resetAt }],
                usageCredits: '1234.5',
                usageCreditsUnlimited: false,
                usageResetCredits: 1,
                resetCards: [{ id: 'card', expiresAt }],
                resetCardsStatus: 'ready',
                usageUpdatedAt: Date.now(),
                usageError: ''
            }
        ],
        status: 'idle',
        deviceCode: '',
        verificationUri: '',
        error: ''
    };
    const wire = {
        snapshot: vi.fn(async () => ok(snapshot)),
        startLogin: vi.fn(async () => ok(snapshot)),
        cancelLogin: vi.fn(async () => ok(snapshot)),
        retryLogin: vi.fn(async () => ok(snapshot)),
        submitCallbackUrl: vi.fn(async () => ok(snapshot)),
        updateAccount: vi.fn(async () => ok(snapshot)),
        deleteAccount: vi.fn(async () => ok(snapshot)),
        refreshCatalog: vi.fn(async () => ok(snapshot)),
        refreshUsage: vi.fn(async () => ok(snapshot)),
        saveModels: vi.fn(async () => ok(snapshot)),
        consumeReset: vi.fn(async () => ok(snapshot)),
        reportUiError: vi.fn(async () => ok(true as const)),
        reportUiReady: vi.fn(async () => ok(true as const))
    } satisfies OpenAIHubWireRemote;
    const selection = { current: { provider: 'openai-hub', model: 'work/model' }, routable: true };
    const unsubscribe = vi.fn();
    const subscribe = vi.fn(() => unsubscribe);
    const directory = { store: { getSnapshot: () => selection, subscribe }, load: vi.fn(async () => selection) };
    let mounted = false;
    const unmount = vi.fn(() => {
        mounted = false;
    });
    const mount = vi.fn(async (contribution: typeof TYPERT_REMOTE) => {
        if (mounted) throw new Error('Duplicate Hub mount');
        expect(contribution.package).toBe('@kalex/dsh-openai-hub');
        expect(new Set(contribution.descriptors.map(item => item.namespace))).toEqual(new Set(['openaiHub']));
        await Promise.resolve();
        mounted = true;
        return unmount;
    });
    const get = vi.fn((key: string) => (mounted && key === 'remote:openaiHub' ? wire : undefined));
    const releaseEffects = () => {
        for (const teardown of disposers.splice(0).toReversed()) teardown();
    };
    const context = {
        remote: { $mount: mount },
        get,
        modelDirectories: { directoryFor: () => directory },
        locale: {
            preference: 'en',
            getSnapshot: () => ({ active }),
            register(namespace: string, language: string, dictionary: Readonly<Record<string, string>>) {
                const id = `${namespace}:${language}`;
                dictionaries.set(id, dictionary);
                return () => {
                    dictionaries.delete(id);
                };
            },
            bind
        },
        effect: (callback: () => () => void) => disposers.push(callback()),
        slots: {
            inject: (_name: string, callback: () => () => void) => disposers.push(callback()),
            register: (options: SlotOptions, component: React.ComponentType<SlotProps>) => {
                const key = `${options.name}:${options.key ?? options.id ?? ''}`;
                if (registrations.has(key)) throw new Error(`Duplicate slot: ${key}`);
                registrations.set(key, { options: { ...options }, component });
                return () => registrations.delete(key);
            }
        }
    };
    interface BundlePlugin {
        apply(value: typeof context): Promise<() => Promise<void>>;
    }
    let plugin: BundlePlugin | undefined;
    let css = '';
    const browser = {
        addEventListener: window.addEventListener.bind(window),
        removeEventListener: window.removeEventListener.bind(window),
        setInterval: window.setInterval.bind(window),
        clearInterval: window.clearInterval.bind(window),
        __ModuleLoader__: {
            load({
                factory,
                meta
            }: {
                factory: (resolve: typeof resolveRuntime) => BundlePlugin;
                meta(): { stylesheets: Record<string, { text(): string }> };
            }) {
                css = meta().stylesheets['lib/dsh-openai-hub.css']?.text() ?? '';
                plugin = factory(resolveRuntime);
            }
        }
    };
    runInNewContext(readFileSync(resolve(import.meta.dirname, '../lib/client.js'), 'utf8'), {
        window: browser,
        console,
        AbortController,
        setInterval,
        clearInterval,
        setTimeout,
        clearTimeout,
        queueMicrotask,
        document,
        navigator,
        HTMLElement
    });
    if (!plugin) throw new Error('OpenAI Hub bundle did not register');
    const client = plugin;
    function view(bundle?: string) {
        const footer = registrations.get('settings.models.footer:openai-hub-models');
        const quota = registrations.get('conversation.composer.dock:openai-hub-quota');
        const overlay = registrations.get('shell.overlay:openai-hub-usage-error');
        if (!footer || !quota || !overlay) throw new Error('OpenAI Hub slots did not register');
        const panel = bundle ? registrations.get(`plugins.bundle.config:${bundle}`) : footer;
        return React.createElement(
            React.Fragment,
            undefined,
            React.createElement(overlay.component, { useTheme, t: bind(overlay.options.locale) }),
            panel &&
                React.createElement(panel.component, {
                    useTheme,
                    t: bind(panel.options.locale),
                    ...(bundle ? { view: 'page' as const } : {})
                }),
            React.createElement(quota.component, {
                useTheme,
                sessionId: 'session',
                t: bind(quota.options.locale)
            })
        );
    }
    function setLocale(language: string) {
        active = language;
    }
    return {
        apply: () => client.apply(context),
        mount,
        get,
        unmount,
        subscribe,
        unsubscribe,
        registrations,
        dictionaries,
        releaseEffects,
        wire,
        snapshot,
        view,
        setLocale,
        css,
        resetAt,
        expiresAt
    };
}

it('releases the Hub contribution on lookup failure and never looks up a failed mount', async () => {
    const { apply, mount, get, unmount, registrations, dictionaries } = loadBundle();
    mount.mockRejectedValueOnce(new Error('Mount failed'));
    await expect(apply()).rejects.toThrow('Mount failed');
    expect(get).not.toHaveBeenCalled();
    expect(unmount).not.toHaveBeenCalled();

    get.mockReturnValueOnce(undefined);
    await expect(apply()).rejects.toThrow('OpenAI Hub Remote service did not mount');
    expect(get).toHaveBeenCalledExactlyOnceWith('remote:openaiHub');
    expect(unmount).toHaveBeenCalledOnce();
    get.mockImplementationOnce(() => {
        throw new Error('Lookup failed');
    });
    await expect(apply()).rejects.toThrow('Lookup failed');
    expect(unmount).toHaveBeenCalledTimes(2);
    expect(registrations.size).toBe(0);
    expect(dictionaries.size).toBe(0);
});

it('offers the first account on the Hub page without a host form and not on another package page', async () => {
    expect(manifest.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-plugin-manager');
    const { apply, releaseEffects, view, wire, snapshot, setLocale } = loadBundle();
    wire.snapshot.mockImplementation(() => ok({ ...snapshot, accounts: [] }));
    const dispose = await apply();
    try {
        const { rerender } = render(view(manifest.name));
        const add = await screen.findByRole('button', { name: 'Add account' });
        setLocale('ru');
        rerender(view(manifest.name));
        expect(screen.getByRole('button', { name: 'Добавить аккаунт' })).toBe(add);
        fireEvent.click(add);
        expect(screen.getByRole('dialog', { name: 'Добавление аккаунта' })).toBeTruthy();
        rerender(view('@kalex/dsh-logger'));
        expect(screen.queryByTestId('openai-hub-models-footer')).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(wire.snapshot).toHaveBeenCalledOnce();
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
});

function expectBlocked() {
    expect(screen.queryByTestId('openai-hub-models-footer-work')).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete account|Sign in|Add account/ })).toBeNull();
}

it('shares the first account read and explicit retry across registered slots and languages', async () => {
    const { apply, releaseEffects, view, wire, snapshot, setLocale } = loadBundle();
    const first = Promise.withResolvers<OpenAICodexSnapshot>();
    const retry = Promise.withResolvers<OpenAICodexSnapshot>();
    wire.snapshot.mockImplementationOnce(() => first.promise.then(ok)).mockImplementationOnce(() => retry.promise.then(ok));
    const dispose = await apply();
    try {
        const { rerender } = render(view());
        expect(screen.getByRole('status').textContent).toContain('Loading accounts...');
        expectBlocked();
        await waitFor(() => expect(wire.snapshot).toHaveBeenCalledOnce());
        setLocale('ru');
        rerender(view(manifest.name));
        expect(screen.getByRole('status').textContent).toContain('Загружаем аккаунты...');
        await act(async () => first.reject(new Error('Offline')));
        expect(screen.getByRole('alert').textContent).toContain('Не удалось загрузить список аккаунтов.');
        expect(screen.queryByRole('button', { name: 'Добавить аккаунт' })).toBeNull();
        setLocale('en');
        rerender(view());
        expect(screen.getByRole('alert').textContent).toContain('Could not load accounts.');
        expect(wire.snapshot).toHaveBeenCalledOnce();
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        rerender(view(manifest.name));
        expect(screen.getByRole('status').textContent).toContain('Loading accounts...');
        expectBlocked();
        await act(async () => retry.resolve({ ...snapshot, accounts: [] }));
        expect(screen.getByRole('button', { name: 'Add account' })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(wire.snapshot).toHaveBeenCalledTimes(2);
        expect(wire.refreshUsage).not.toHaveBeenCalled();
        expect(wire.refreshCatalog).not.toHaveBeenCalled();
        expect(wire.startLogin).not.toHaveBeenCalled();
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
});

it('blocks stale account actions until a fresh check and drops deletion on same-ID replacement', async () => {
    const { apply, releaseEffects, view, wire, snapshot, setLocale } = loadBundle({ loggedIn: false });
    const dispose = await apply();
    try {
        const { rerender } = render(view());
        fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
        expect(screen.getByText('Delete this account and its settings?')).toBeTruthy();
        rerender(view('@kalex/dsh-logger'));
        await Promise.resolve();

        const accounts = snapshot.accounts.map(account => ({ ...account, displayName: 'Replacement', resetScope: crypto.randomUUID() }));
        const check = Promise.withResolvers<OpenAICodexSnapshot>();
        wire.snapshot.mockImplementationOnce(() => check.promise.then(ok)).mockImplementation(() => ok({ ...snapshot, accounts }));
        rerender(view(manifest.name));
        await waitFor(() => expect(wire.snapshot).toHaveBeenCalledTimes(2));
        expect(screen.getByRole('status').textContent).toContain('Checking accounts...');
        expectBlocked();
        setLocale('ru');
        rerender(view(manifest.name));
        expect(screen.getByRole('status').textContent).toContain('Проверяем аккаунты...');
        await act(async () => check.reject(new Error('Offline')));
        expect(screen.getByRole('alert').textContent).toContain('Не удалось проверить аккаунты. Повторите попытку.');
        expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy();
        setLocale('en');
        rerender(view(manifest.name));
        expect(screen.getByRole('alert').textContent).toContain('Could not check accounts. Try again.');
        expectBlocked();
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        expect(await screen.findByText('Replacement')).toBeTruthy();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(wire.snapshot).toHaveBeenCalledTimes(3);
        expect(wire.deleteAccount).not.toHaveBeenCalled();
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
});

it('does not read another snapshot when saving models fails after disposal', async () => {
    const { apply, releaseEffects, view, wire } = loadBundle();
    const save = Promise.withResolvers<OpenAICodexSnapshot>();
    wire.saveModels.mockImplementationOnce(() => save.promise.then(ok));
    const dispose = await apply();
    try {
        render(view(manifest.name));
        const row = await screen.findByTestId('openai-hub-models-footer-work');
        fireEvent.click(within(row).getByTestId('dsh-button'));
        fireEvent.click(screen.getByRole('button', { name: 'Edit models' }));
        fireEvent.change(screen.getByDisplayValue('Model'), { target: { value: 'Renamed' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(wire.saveModels).toHaveBeenCalledOnce();
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
    await act(async () => save.reject(new Error('Write failed')));
    expect(wire.snapshot).toHaveBeenCalledOnce();
});

it('does not request a missing catalog when a login poll succeeds after disposal', async () => {
    const { apply, releaseEffects, view, wire, snapshot } = loadBundle({ loggedIn: false });
    const poll = Promise.withResolvers<OpenAICodexSnapshot>();
    const dispose = await apply();
    try {
        render(view());
        fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
        wire.startLogin.mockImplementationOnce(() => ok({ ...snapshot, status: 'starting' as const }));
        wire.snapshot.mockImplementationOnce(() => poll.promise.then(ok));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
        await waitFor(() => expect(wire.snapshot).toHaveBeenCalledTimes(2));
        expect(wire.startLogin).toHaveBeenCalledOnce();
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
    await act(async () => {
        poll.resolve({
            ...snapshot,
            status: 'done',
            accounts: snapshot.accounts.map(account => ({ ...account, loggedIn: true, catalogStatus: 'fallback' as const }))
        });
    });
    expect(wire.refreshCatalog).not.toHaveBeenCalled();
});

it('shares an open editor and a single quota poll with chat when changing panels', async ({ onTestFinished }) => {
    vi.useFakeTimers();
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const { apply, releaseEffects, view, subscribe, wire } = loadBundle({ autoRefreshLimits: true });
    const dispose = await apply();
    try {
        const { rerender } = render(view());
        await act(() => vi.advanceTimersByTimeAsync(0));
        const row = screen.getByTestId('openai-hub-models-footer-work');
        fireEvent.click(within(row).getByTestId('dsh-button'));
        fireEvent.click(screen.getByRole('button', { name: 'Edit models' }));
        fireEvent.change(screen.getByDisplayValue('Model'), { target: { value: 'Draft' } });
        const dock = screen.getByTestId('openai-hub-quota-dock');
        for (const bundle of [manifest.name, undefined]) {
            rerender(view(bundle));
            expect(screen.getByDisplayValue('Draft')).toBeTruthy();
            expect(screen.getByTestId('openai-hub-quota-dock')).toBe(dock);
            expect(dock.textContent).toContain('90%');
        }
        expect(wire.refreshUsage).not.toHaveBeenCalled();
        await act(() => vi.advanceTimersByTimeAsync(300_000));
        expect(wire.refreshUsage).toHaveBeenCalledExactlyOnceWith({ accountLabel: 'work', automatic: true }, expect.any(AbortSignal));
        expect(wire.snapshot).toHaveBeenCalledOnce();
        expect(wire.saveModels).not.toHaveBeenCalled();
        expect(subscribe).toHaveBeenCalledOnce();
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
    await vi.advanceTimersByTimeAsync(300_000);
    expect(wire.refreshUsage).toHaveBeenCalledOnce();
});

it('ships the measured page clearance on the registered models footer without demo styles', async () => {
    const { apply, releaseEffects, view, css } = loadBundle();
    const dispose = await apply();
    try {
        const { rerender } = render(view());
        const footer = await screen.findByTestId('openai-hub-models-footer');
        const rules = new CSSStyleSheet();
        rules.replaceSync(css);
        const divider = Array.from(rules.cssRules).filter(
            (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && footer.matches(rule.selectorText) && !!rule.style.borderTop
        );
        expect(divider.map(rule => [rule.style.marginTop, rule.style.paddingTop])).toEqual([['4px', '20px']]);
        const reserved = Array.from(rules.cssRules).some(
            rule =>
                rule instanceof CSSStyleRule && rule.style.paddingBottom.includes('--dsh-notice-space') && footer.matches(rule.selectorText)
        );
        expect(reserved).toBe(true);
        rerender(view(manifest.name));
        const page = await screen.findByTestId('openai-hub-models-footer');
        expect(divider.some(rule => page.matches(rule.selectorText))).toBe(false);
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
});

it('reads and saves models through the mounted Hub service with one subscription per activation', async () => {
    const { apply, get, unmount, subscribe, unsubscribe, registrations, releaseEffects, wire, view } = loadBundle();
    for (const activation of [1, 2]) {
        const dispose = await apply();
        try {
            expect(get).toHaveBeenCalledTimes(activation);
            expect(get).toHaveBeenLastCalledWith('remote:openaiHub');
            expect(registrations.size).toBe(4);
            expect(registrations.get(`plugins.bundle.config:${manifest.name}`)?.options).toStrictEqual({
                name: 'plugins.bundle.config',
                key: manifest.name,
                locale: 'settings.openai-hub'
            });
            const footer = registrations.get('settings.models.footer:openai-hub-models')?.options;
            expect(footer).toMatchObject({ order: 60, locale: 'settings.openai-hub' });
            expect(typeof footer?.label === 'function' && footer.label()).toBe('OpenAI Hub');
            render(view(activation === 1 ? undefined : manifest.name));
            const row = await screen.findByTestId('openai-hub-models-footer-work');
            expect(wire.snapshot).toHaveBeenCalledTimes(activation);
            expect(subscribe).toHaveBeenCalledTimes(activation);
            fireEvent.click(within(row).getByTestId('dsh-button'));
            fireEvent.click(await screen.findByRole('button', { name: 'Edit models' }));
            fireEvent.change(await screen.findByDisplayValue('Model'), { target: { value: 'Renamed' } });
            fireEvent.click(screen.getByRole('button', { name: 'Save' }));
            await waitFor(() => expect(wire.saveModels).toHaveBeenCalledTimes(activation));
            expect(wire.saveModels).toHaveBeenLastCalledWith({
                accountLabel: 'work',
                models: [{ id: 'model', name: 'Renamed', enabled: true }]
            });
            await screen.findByRole('button', { name: 'Edit models' });
            expect(screen.queryByRole('complementary')).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }));
            const notice = await screen.findByRole('complementary');
            expect(notice.dataset.queued).toBe('true');
            expect(wire.refreshCatalog).toHaveBeenCalledTimes(activation);
            expect(notice.textContent).toContain('Model list for work updated.');
            fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss notification' }));
        } finally {
            cleanup();
            releaseEffects();
            await dispose();
        }
        expect(unsubscribe).toHaveBeenCalledTimes(activation);
        expect(unmount).toHaveBeenCalledTimes(activation);
        expect(registrations.size).toBe(0);
    }
});

it('keeps the add-account spacing when the quota tooltip joins the footer', async () => {
    const { apply, css, view, releaseEffects } = loadBundle();
    const dispose = await apply();
    const sheet = document.createElement('style');
    sheet.textContent = css;
    document.head.append(sheet);
    try {
        render(view());
        const row = await screen.findByTestId('openai-hub-models-footer-work');
        const panel = document.querySelector('[data-add-account]')?.parentElement;
        const limit = within(row).getByText('90%');
        if (!panel) throw new Error('Missing add-account panel');
        expect(getComputedStyle(panel).marginTop).toBe('4px');
        fireEvent.pointerEnter(limit);
        expect(panel.nextElementSibling?.textContent).toContain('5-hour limit: 90%');
        expect(getComputedStyle(panel).marginTop).toBe('4px');
        fireEvent.pointerLeave(limit);
        expect(getComputedStyle(panel).marginTop).toBe('4px');
    } finally {
        sheet.remove();
        cleanup();
        releaseEffects();
        await dispose();
    }
});

function style(group: CSSRule[], element: Element | null) {
    return group.find((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText === `.${element?.className}`)
        ?.style;
}

it('relocalizes the built, open OpenAI Hub footer, quota and settings without fetching again', async () => {
    const { apply, wire, css, view, setLocale, resetAt, expiresAt, dictionaries, releaseEffects } = loadBundle();
    const dispose = await apply();
    try {
        expect(wire.snapshot).not.toHaveBeenCalled();
        expect(wire.refreshUsage).not.toHaveBeenCalled();
        const { rerender } = render(view());
        const summary = await screen.findByText('Models: 1/1');
        const row = screen.getByTestId('openai-hub-models-footer-work');
        // Проверяем подключенные к реальной разметке правила, а не хеши CSS Modules или размеры из jsdom.
        const ring = row.querySelector<SVGElement>('svg[data-size="standard"]');
        expect(ring?.style.getPropertyValue('--dsh-progress-color')).toBe('var(--dsh-ui-info)');
        const hasFocusRule = (root: HTMLElement) =>
            css
                .split('}')
                .some(
                    rule =>
                        [...root.classList].some(name => rule.includes(`.${name} `)) &&
                        rule.includes(':focus-visible') &&
                        rule.includes('outline:2px solid var(--dsh-ui-info)') &&
                        rule.includes('outline-offset:2px')
                );
        expect(hasFocusRule(screen.getByTestId('openai-hub-models-footer'))).toBe(true);
        const bar = row.querySelector('[data-enabled]')?.parentElement;
        const metrics = bar?.parentElement?.parentElement;
        if (!bar || !metrics) throw new Error('Missing model count or quota group');
        expect(document.querySelector('style[data-plugin-css]')).toBeNull();
        expect(css).toContain('--dsh-ui-text:');
        // В сборке несколько контейнеров с одинаковым условием. Не захватываем соседние базовые правила.
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        const rules = Array.from(sheet.cssRules);
        const container = (condition: string) =>
            rules.flatMap(rule => (rule instanceof CSSContainerRule && rule.conditionText === condition ? Array.from(rule.cssRules) : []));
        const base = style(rules, bar);
        expect(base?.width).toBe('98px');
        expect(base?.height).toBe('4px');
        expect(base?.flex).toBe('0 0 auto');
        expect(style(rules, metrics)?.justifyContent).toBe('center');
        expect(style(rules, metrics)?.gap).toBe('16px');
        expect(style(rules, metrics.parentElement)?.gap).toBe('16px');
        expect(style(rules, row)?.background).toBe('');
        expect(style(rules, row)?.padding).toBe('16px 18px');
        const compact = container('(540px <= width <= 605px)');
        expect(style(compact, metrics.parentElement)?.gridTemplateColumns).toBe('minmax(86px, 1fr) minmax(0px, 4fr) minmax(86px, 1fr)');
        expect(style(compact, metrics)?.flexWrap).toBe('nowrap');
        const narrow = container('(width < 540px)');
        expect(style(narrow, bar)?.width).toBe('72px');
        expect(style(narrow, metrics)?.justifyContent).toBe('space-between');
        expect(style(narrow, metrics.parentElement)?.gridTemplateAreas).toBe('"name actions" "usage usage"');
        const gear = within(row).getByTestId('dsh-button');
        expect(
            gear.querySelector('svg[aria-hidden="true"][fill="none"][stroke="currentColor"][stroke-width="1.7"] path')?.getAttribute('d')
        ).toContain('M10 3l.5-2h3');
        const gearRule = [...gear.classList]
            .map(name => css.split(` .${name}{`)[1]?.split('}')[0])
            .find(rule => rule?.includes('width:32px'));
        expect(gearRule).toContain('height:32px');
        expect(gearRule).toContain('border:1px solid var(--dsh-ui-border-strong)');
        fireEvent.click(gear);
        const settings = screen.getByTestId('dsh-modal-card');
        expect(hasFocusRule(settings)).toBe(true);
        const quotaRoot = await screen.findByTestId('openai-hub-quota-dock');
        fireEvent.click(within(quotaRoot).getByRole('button'));
        const quotaDetails = screen.getAllByText('5-hour limit').find(node => !settings.contains(node));
        expect(quotaDetails).toBeDefined();
        const reset = within(settings).getByText(/Resets in/);
        fireEvent.pointerEnter(reset);
        const resetTooltip = await screen.findByText(new Date(resetAt).toLocaleString('en'));
        const close = within(settings).getByRole('button', { name: 'Close' });
        expect(settings.textContent).toContain(new Date(expiresAt).toLocaleString('en'));
        expect(settings.textContent).toContain(new Intl.NumberFormat('en').format(1234.5));
        const calls = () => Object.values(wire).map(endpoint => endpoint.mock.calls.length);
        const before = calls();

        setLocale('ru');
        rerender(view());
        expect(screen.getByTestId('dsh-modal-card')).toBe(settings);
        expect(within(settings).getByRole('button', { name: 'Закрыть' })).toBe(close);
        expect(summary.textContent).toBe('Модели: 1/1');
        expect(quotaDetails?.textContent).toBe('Лимит на 5 часов');
        expect(settings.textContent).toContain(new Date(expiresAt).toLocaleString('ru'));
        expect(settings.textContent).toContain(new Intl.NumberFormat('ru').format(1234.5));
        expect(resetTooltip.textContent).toBe(new Date(resetAt).toLocaleString('ru'));
        expect(within(quotaRoot).getByRole('button').textContent).toContain('90%');
        expect(calls()).toStrictEqual(before);

        setLocale('en');
        rerender(view());
        expect(within(settings).getByRole('button', { name: 'Close' })).toBe(close);
        expect(summary.textContent).toBe('Models: 1/1');
        expect(quotaDetails?.textContent).toBe('5-hour limit');
        expect(calls()).toStrictEqual(before);
    } finally {
        cleanup();
        releaseEffects();
        await dispose();
    }
    expect(dictionaries.size).toBe(0);
});
