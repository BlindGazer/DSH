// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { DshThemeProps } from '@kalex/dsh-core';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { LoggerWireRemote } from '../src/client/remote.ts';
import { dismissNotifications } from './dismissNotifications.ts';

function required<T>(value: T | null | undefined, message = 'Missing test fixture element'): T {
    if (value === null || value === undefined) throw new Error(message);
    return value;
}

function clickText(scope: ParentNode, text: string) {
    const button = [...scope.querySelectorAll('button')].find(
        element => element.textContent === text || element.getAttribute('aria-label') === text
    );
    React.act(() => required(button, `Missing button ${text}`).click());
}

type Disposer = () => void | Promise<void>;
type ReadState = 'ready' | 'loading' | 'error';
interface SlotProps extends DshThemeProps {
    readonly t: (key: string) => string;
    readonly view?: 'summary' | 'page';
    readonly packageName?: string;
}
interface Registration {
    readonly id: string;
    readonly name: string;
    readonly key?: string;
    readonly locale: string;
}
const modules = { react: React, 'react-dom': ReactDOM, 'react/jsx-runtime': jsxRuntime };
const useTheme: DshThemeProps['useTheme'] = select => select({ active: { colorScheme: 'dark' } });
function resolveRuntime(name: string) {
    if (name === 'react' || name === 'react-dom' || name === 'react/jsx-runtime') return modules[name];
    throw new Error(`Unexpected runtime import: ${name}`);
}

const disposers: Disposer[] = [];
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
    dismissNotifications();
    React.act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const dispose of disposers.splice(0).toReversed()) await dispose();
});

async function mountBundle(locale = 'ru', readState: ReadState = 'ready') {
    const registrations = new Map<string, { options: Registration; component: React.ComponentType<SlotProps> }>();
    const dictionaries = new Map<string, Readonly<Record<string, string>>>();
    let activeLocale = locale;
    const translator = (namespace: string, language: string) => (key: string) =>
        required(dictionaries.get(`${namespace}:${language}`)?.[key], `Missing locale key ${key}`);
    const wire = {
        read: vi.fn(async () => ({ ok: true, value: { config: { enabled: true }, resolvedPath: 'C:/logs', packageNames: ['pkg'] } })),
        save: vi.fn(),
        previewPath: vi.fn()
    };
    if (readState === 'loading') wire.read.mockReturnValue(new Promise(() => {}));
    if (readState === 'error') wire.read.mockRejectedValue(new Error('Synthetic read failure'));
    let mounted = false;
    const context = {
        remote: {
            async $mount() {
                await Promise.resolve();
                mounted = true;
                return () => {
                    mounted = false;
                };
            }
        },
        get: (key: string) => (mounted && key === 'remote:loggerSettings' ? wire : undefined),
        locale: {
            getSnapshot: () => ({ active: activeLocale, revision: 0 }),
            register: (namespace: string, language: string, value: Readonly<Record<string, string>>) => {
                const id = `${namespace}:${language}`;
                dictionaries.set(id, value);
                return () => {
                    dictionaries.delete(id);
                };
            },
            bind: (namespace: string) => (key: string) => translator(namespace, activeLocale)(key)
        },
        effect: (callback: () => Disposer) => disposers.push(callback()),
        slots: {
            inject: (_name: string, callback: () => Disposer) => disposers.push(callback()),
            register: (options: Registration, component: React.ComponentType<SlotProps>) => {
                expect(registrations.has(options.id)).toBe(false);
                registrations.set(options.id, { options, component });
                return () => {
                    registrations.delete(options.id);
                };
            }
        }
    };
    interface BundlePlugin {
        apply(value: typeof context): Promise<Disposer>;
    }
    let plugin: BundlePlugin | undefined;
    let css = '';
    const browser = {
        addEventListener: window.addEventListener.bind(window),
        removeEventListener: window.removeEventListener.bind(window),
        __ModuleLoader__: {
            load({
                factory,
                meta
            }: {
                factory: (resolve: typeof resolveRuntime) => BundlePlugin;
                meta(): { stylesheets: Record<string, { text(): string }> };
            }) {
                css = required(meta().stylesheets['lib/dsh-logger.css']).text();
                plugin = factory(resolveRuntime);
            }
        }
    };
    runInNewContext(readFileSync(resolve(import.meta.dirname, '../lib/client.js'), 'utf8'), {
        window: browser,
        document,
        navigator,
        Node,
        Element,
        HTMLElement,
        Error,
        console,
        crypto: window.crypto,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        queueMicrotask
    });
    const dispose = await required<BundlePlugin>(plugin, 'Logger bundle did not register').apply(context);
    disposers.push(dispose);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    host.dataset.slot = 'plugins.bundle.config';
    document.body.append(host);
    const mountedRoot = createRoot(host);
    root = mountedRoot;
    const page = required(registrations.get('dsh-logger'), 'Logger settings did not register');
    const overlay = required(registrations.get('dsh-logger-notifications'), 'Logger overlay did not register');
    expect(registrations.size).toBe(2);
    expect(page.options).toMatchObject({ name: 'plugins.bundle.config', key: '@kalex/dsh-logger', locale: 'settings.logger' });
    expect(overlay.options.name).toBe('shell.overlay');
    const setLocale = async (language: string, view: 'page' | 'summary' = 'page', packageName?: string) => {
        activeLocale = language;
        await React.act(async () =>
            mountedRoot.render(
                React.createElement(
                    React.Fragment,
                    null,
                    React.createElement(page.component, {
                        useTheme,
                        t: translator(page.options.locale, language),
                        view,
                        ...(packageName ? { packageName } : {})
                    }),
                    React.createElement(overlay.component, { useTheme, t: translator(overlay.options.locale, language) })
                )
            )
        );
    };
    await setLocale(locale, 'summary');
    await setLocale(locale, 'page', '@example/another-package');
    expect(wire.read).not.toHaveBeenCalled();
    expect(host.querySelector('form')).toBeNull();
    await setLocale(locale);
    if (readState === 'ready') {
        expect(document.body.textContent).toContain('pkg');
        expect(host.querySelectorAll('form')).toHaveLength(1);
    }
    return { wire, setLocale, css };
}

it('matches literal Russian mockup labels and keeps global/plugin collections independent', async () => {
    await mountBundle();
    const labels = [
        'Общие настройки',
        'Уровень по умолчанию',
        'Максимальный размер файла, МиБ',
        'Отдельный лимит для каждого файла плагина',
        'Каталог логов',
        'Фактический путь:',
        'Дополнительное скрытие данных',
        'Общие коллекции для всех плагинов. Базовая защита всегда включена.',
        'Ключи',
        'Пути',
        'Имя ключа на любой глубине, например email или token.',
        'Точный путь через точку, например user.email или request.headers.authorization.',
        'Нет дополнительных правил',
        'Подключённые плагины',
        'Поиск плагина',
        'Отменить',
        'Сохранить'
    ];
    for (const label of labels) expect(document.body.textContent).toContain(label);
    const global = required(document.querySelector('form > div > section'));
    const collections = [...global.querySelectorAll('section')];
    expect(collections.map(section => required(section.querySelector('h3')).textContent)).toEqual(['Ключи', 'Пути']);
    for (const collection of collections) {
        expect(required(collection.querySelector('details')).open).toBe(true);
        React.act(() => required(collection.querySelector<HTMLElement>('summary')).click());
        expect(required(collection.querySelector('details')).open).toBe(false);
        React.act(() => required(collection.querySelector<HTMLElement>('summary')).click());
    }
    clickText(global, 'Добавить ключ');
    clickText(global, 'Добавить путь');
    expect(collections.map(section => section.querySelectorAll('input').length)).toEqual([1, 1]);
    const plugin = required(document.querySelector('article'));
    expect(plugin.querySelector('button[data-checked="true"]')).not.toBeNull();
    expect(plugin.querySelector('button[aria-label="Настроить pkg"] svg')).not.toBeNull();
    clickText(plugin, 'Настроить pkg');
    for (const label of [
        'Уровень логирования',
        'Лимит файла, МиБ',
        'Общий: Info',
        'Пустое поле: общий лимит 10 МиБ',
        'Коллекции плагина дополняют общие правила. Базовая защита всегда включена.',
        'Сбросить к общим'
    ]) {
        expect(plugin.textContent).toContain(label);
    }
    const pluginCollections = [...plugin.querySelectorAll('section')];
    for (const collection of pluginCollections) {
        expect(required(collection.querySelector('details')).open).toBe(true);
    }
    clickText(plugin, 'Добавить ключ');
    clickText(plugin, 'Добавить путь');
    expect(pluginCollections.map(section => section.querySelectorAll('input').length)).toEqual([1, 1]);
    clickText(required(pluginCollections[0]), 'Удалить: Ключ 1');
    expect(pluginCollections.map(section => section.querySelectorAll('input').length)).toEqual([0, 1]);
    expect(collections.map(section => section.querySelectorAll('input').length)).toEqual([1, 1]);
    clickText(required(collections[1]), 'Удалить: Путь 1');
    expect(collections.map(section => section.querySelectorAll('input').length)).toEqual([1, 0]);
    expect(document.body.textContent).toContain('Есть несохранённые изменения');
});

it.each(['loading', 'error'] as const)('uses the loader stylesheet in the %s state without mounting a panel', async state => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { css } = await mountBundle('en', state);
    expect(document.querySelector('form')).toBeNull();
    const section = required(document.querySelector('section.dsh-core-root'));
    const featureClass = [...section.classList].find(name => name !== 'dsh-core-root');
    expect(section.querySelector('style')).toBeNull();
    expect(css).toContain(`.${featureClass}`);
    expect(document.body.textContent).toContain(state === 'loading' ? 'Loading logger settings...' : 'Could not load logger settings.');
});

it('requires the Core path confirmation before saving through the bundled client', async () => {
    const { wire } = await mountBundle();
    expect(wire.read).toHaveBeenCalledOnce();
    wire.previewPath.mockResolvedValue({
        ok: true,
        value: { path: 'C:/new-logs', controlled: 1, unknown: 1, deleted: ['pkg.jsonl'], preserved: ['notes.txt'] }
    });
    wire.save.mockResolvedValue({
        ok: true,
        value: { config: { enabled: true, path: 'C:/new-logs' }, resolvedPath: 'C:/new-logs', packageNames: ['pkg'] }
    });
    const input = required(document.querySelector<HTMLInputElement>('form > div > section input[type="text"]'));
    React.act(() => {
        required(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set).call(input, 'C:/new-logs');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await React.act(async () => required(document.querySelector<HTMLButtonElement>('footer button[type="submit"]')).click());
    const dialog = required(document.querySelector('[data-testid="dsh-modal-card"]'));
    expect(dialog.textContent).toContain('Сменить каталог логов?');
    expect(dialog.textContent).toContain('pkg.jsonl');
    expect(dialog.textContent).toContain('notes.txt');
    expect(wire.save).not.toHaveBeenCalled();
    await React.act(async () => clickText(dialog, 'Сменить'));
    expect(wire.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ confirmPathChange: true, cleanupPaths: ['pkg.jsonl'] }));
});

it('returns a rejected path to its field without a modal or notification', async () => {
    const { wire } = await mountBundle();
    wire.previewPath.mockResolvedValue({ ok: false, error: new Error('Logger path must be absolute') });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const input = required(document.querySelector<HTMLInputElement>('form > div > section input[type="text"]'));
    React.act(() => {
        required(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set).call(input, 'relative');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await React.act(async () => required(document.querySelector<HTMLButtonElement>('footer button[type="submit"]')).click());
    expect(required(input.parentElement).textContent).toContain('Проверьте абсолютный путь');
    expect(document.activeElement).toBe(input);
    expect(document.querySelector('[data-testid="dsh-modal-card"], aside[data-severity]')).toBeNull();
    expect(wire.save).not.toHaveBeenCalled();
    clickText(required(document.querySelector('footer')), 'Отменить');
    expect(required(input.parentElement).textContent).not.toContain('Проверьте абсолютный путь');
    expect(document.activeElement).toBe(document.querySelector('footer button[aria-label="Перезагрузить"]'));
});

it('does not save a stale preview after cancelling reload and only confirms the fresh list for the same path', async () => {
    const { wire } = await mountBundle();
    const pending = Promise.withResolvers<Awaited<ReturnType<LoggerWireRemote['previewPath']>>>();
    const path = 'C:/pending';
    const preview = { path, controlled: 1, unknown: 0, deleted: ['fresh.jsonl'], preserved: [] };
    wire.previewPath.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ ok: true, value: preview });
    wire.save.mockResolvedValueOnce({ ok: true, value: { config: { enabled: true, path }, resolvedPath: path, packageNames: ['pkg'] } });
    const input = required(document.querySelector<HTMLInputElement>('form > div > section input[type="text"]'));
    React.act(() => {
        required(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set).call(input, path);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const footer = required(document.querySelector('footer'));
    clickText(footer, 'Сохранить');
    expect(footer.textContent).toContain('Проверка пути');
    clickText(footer, 'Перезагрузить');
    clickText(required(document.querySelector('[data-testid="dsh-modal-card"]')), 'Отмена');
    await React.act(async () => pending.resolve({ ok: true, value: { ...preview, deleted: ['stale.jsonl'] } }));
    expect(document.querySelector('[data-testid="dsh-modal-card"]')).toBeNull();
    expect(wire.read).toHaveBeenCalledOnce();
    expect(wire.save).not.toHaveBeenCalled();
    await React.act(async () => clickText(footer, 'Сохранить'));
    expect(wire.previewPath.mock.calls).toEqual([[{ path }], [{ path }]]);
    const dialog = required(document.querySelector('[data-testid="dsh-modal-card"]'));
    expect(dialog.textContent).toContain('fresh.jsonl');
    expect(dialog.textContent).not.toContain('stale.jsonl');
    expect(wire.save).not.toHaveBeenCalled();
    await React.act(async () => clickText(dialog, 'Сменить'));
    expect(wire.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cleanupPaths: ['fresh.jsonl'] }));
});

it('loads the English production settings renderer', async () => {
    await mountBundle('en');
    for (const label of ['Global settings', 'Connected plugins', 'Keys', 'Paths', 'Save']) {
        expect(document.body.textContent).toContain(label);
    }
});

it('updates the mounted settings and queued feedback without refetching or exposing the raw diagnostic', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { wire, setLocale } = await mountBundle('en');
    const rawMessage = 'Save: Сохранить <raw diagnostic>';
    wire.save.mockResolvedValue({ ok: false, error: new Error(rawMessage) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const form = required(document.querySelector('form'));
    const heading = required(form.querySelector('h2'));
    const reload = required(form.querySelector('button[aria-label="Reload"]'));
    const limit = required(form.querySelector<HTMLInputElement>('input[type="number"]'));
    React.act(() => {
        required(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set).call(limit, '23');
        limit.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await React.act(async () => required(form.querySelector<HTMLButtonElement>('button[type="submit"]')).click());
    const notice = required(document.querySelector('aside'));

    expect(heading.textContent).toBe('Global settings');
    expect(notice.textContent).not.toContain(rawMessage);
    expect(notice.getAttribute('aria-label')).toBe('Logger / Error');
    expect(notice.textContent).not.toContain('Logger / Error');
    await React.act(async () => required(notice.querySelector<HTMLButtonElement>('button[aria-label="Copy"]')).click());
    expect(writeText).toHaveBeenCalledExactlyOnceWith('Could not save logger settings.');
    await setLocale('ru');
    expect(heading.textContent).toBe('Общие настройки');
    expect(reload.getAttribute('aria-label')).toBe('Перезагрузить');
    expect(notice.textContent).toContain('Не удалось сохранить настройки логирования.');
    expect(notice.textContent).not.toContain(rawMessage);
    await setLocale('en');
    expect(heading.textContent).toBe('Global settings');
    expect(reload.getAttribute('aria-label')).toBe('Reload');
    expect(notice.textContent).toContain('Could not save logger settings.');
    expect(notice.textContent).not.toContain(rawMessage);
    expect(document.querySelector('form')).toBe(form);
    expect(limit.value).toBe('23');
    expect(wire.read).toHaveBeenCalledOnce();
    expect(wire.save).toHaveBeenCalledOnce();
    expect(wire.previewPath).not.toHaveBeenCalled();
    await setLocale('ru', 'page', '@example/other');
    expect(document.querySelector('form')).toBeNull();
    expect(document.body.textContent).not.toContain('C:/logs');
    expect(document.querySelector('aside')?.textContent).toContain('Не удалось сохранить настройки логирования.');
    await setLocale('en', 'page', '@kalex/dsh-logger');
    expect(document.querySelectorAll('form')).toHaveLength(1);
    expect(document.querySelectorAll('aside')).toHaveLength(1);
    expect(wire.read).toHaveBeenCalledTimes(2);
});

// Проверяет доставку CSS production bundle, не геометрию или скриншот браузера.
it('supplies feature CSS matching the compiled panel classes through the DSH loader', async () => {
    // В общем jsdom уже могут быть стили Vite от других тестов.
    const existingStyles = new Set(document.querySelectorAll('style'));
    const { css } = await mountBundle();
    const panel = required(document.querySelector('form'));
    const featureClass = [...panel.classList].find(name => name !== 'dsh-core-root');
    expect(featureClass).toBeTruthy();
    expect([...document.querySelectorAll('style')].filter(style => !existingStyles.has(style))).toHaveLength(0);
    expect(css.includes(`.${featureClass}`), `Missing injected CSS for ${featureClass}`).toBe(true);
    const declarations = (element: Element, suffix = '') => {
        const className = [...element.classList].find(name => name.startsWith('_'));
        expect(className).toBeTruthy();
        const selector = `.${className}${suffix}`;
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const match = new RegExp(`${escaped}\\s*\\{([^}]+)\\}`).exec(css);
        expect(match, `Missing compiled selector ${selector}`).not.toBeNull();
        return required(match?.[1]).replace(/\s/g, '');
    };
    expect(declarations(panel)).toContain('display:grid');
    expect(declarations(panel)).not.toMatch(/(?:^|;)padding:/);
    expect(css).toMatch(/padding-(?:block-end|bottom):\s*var\(--logger-notice-space\)/);
    expect(css).toMatch(/scroll-margin-(?:block-end|bottom):\s*var\(--logger-notice-space\)/);
    const directory = required(panel.querySelector('input[type="text"]'));
    const search = required(panel.querySelector('input[id^="search-"]'));
    const mono = required([...directory.classList].find(name => !search.classList.contains(name)));
    expect(css).toMatch(new RegExp(`\\.${mono}\\s*\\{[^}]*font-family:\\s*Consolas,\\s*monospace`, 'i'));
    expect(declarations(panel, ' h2')).toContain('font-size:16px');
    const footer = required(panel.querySelector('footer'));
    const reload = required(footer.querySelector('button[aria-label="Перезагрузить"]'));
    expect(reload.querySelector('svg')).not.toBeNull();
    expect(reload.textContent).toBe('');
    const body = required(footer.previousElementSibling);
    expect(body.contains(footer)).toBe(false);
    expect(declarations(body)).toContain('container-type:inline-size');
    expect(declarations(body)).not.toContain('overflow:auto');
    expect(css).not.toContain('settings.section');
    expect(footer.querySelector('button:last-child[type="submit"]')).not.toBeNull();
    expect(declarations(panel)).toContain('grid-template-columns:minmax(0,1fr)');
    expect(declarations(panel, ' h3')).toContain('font-size:14px');
    expect(declarations(required(document.querySelector('fieldset')))).toContain('border:0');
    const sections = [...body.querySelectorAll(':scope > section')];
    expect(sections).toHaveLength(2);
    expect(sections.every(section => section.classList.length === 0)).toBe(true);
    const plugin = required(panel.querySelector('article'));
    expect(css).toContain('background:var(--dsh-ui-elevated)');
    const header = required(plugin.querySelector('header'));
    expect(declarations(header)).toContain('grid-template-columns:minmax(0,1fr)auto');
    expect(declarations(header, ' h3')).toContain('white-space:nowrap');
    const name = required(header.querySelector('h3 label code'));
    expect(name.textContent).toBe('pkg');
    expect(name.closest('[title]')).toBeNull();
    React.act(() => {
        name.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    const hint = required(panel.closest('[data-theme]')?.querySelector(':scope > span'));
    expect(hint.textContent).toBe('pkg');
    React.act(() => {
        name.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
    });
    expect(hint.isConnected).toBe(false);
    expect(required(header.querySelector('label')).control).toBe(header.querySelector('button[data-checked]'));
    expect(required(panel.querySelector<HTMLLabelElement>('h2 label')).control).toBe(panel.querySelector('button[data-checked]'));
    expect(header.querySelector('button[role="switch"][aria-label="pkg"][aria-checked]')).toBe(
        header.querySelector('button[data-checked]')
    );
    expect(panel.querySelector('button[role="switch"][aria-label="Общие настройки"][aria-checked]')).toBe(
        panel.querySelector('button[data-checked]')
    );
    const controls = required(header.querySelector('div'));
    expect(declarations(controls, ' button')).toContain('border:0');
    expect(controls.querySelectorAll('button')).toHaveLength(2);
    const collections = [...required(sections[0]).querySelectorAll('section')];
    expect(collections).toHaveLength(2);
    for (const collection of collections) expect(declarations(collection)).toContain('border:1pxsolidvar(--dsh-ui-border)');
    expect(declarations(required(required(collections[0]).parentElement))).toContain('grid-template-columns:repeat(2,minmax(0,1fr))');
    expect(css).toMatch(/@container\s*\((?:max-width:\s*520px|width\s*<=\s*520px)\)/);
});
