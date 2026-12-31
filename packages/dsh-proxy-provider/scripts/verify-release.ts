import assert from 'node:assert/strict';
import { glob, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import type { DshThemeProps } from '@kalex/dsh-core';
import { type ClientRegistration, createReleaseChecks, type SlotRegistration } from '../../../scripts/release-checks.ts';
import type manifest from '../package.json';

function assertFooterLabel(options: SlotRegistration['options']): asserts options is SlotRegistration['options'] & { label: () => string } {
    assert.equal(typeof options.label, 'function');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg: typeof manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const patch = await readFile(resolve(root, 'cordis.patch.yml'), 'utf8');
const { check, failures } = createReleaseChecks();

const targets = new Set<string>();
for (const entry of Object.values(pkg.exports || {})) {
    if (typeof entry === 'string') targets.add(entry);
    else if (entry && typeof entry === 'object') {
        for (const target of Object.values(entry)) {
            if (typeof target === 'string') targets.add(target);
        }
    }
}
for (const match of patch.matchAll(/name:\s*["']?\.\/([^\s"']+)/g)) targets.add(`./${match[1]}`);
for (const target of targets) {
    await check(`non-empty ${target}`, async () => {
        const files = target.includes('*') ? await Array.fromAsync(glob(target, { cwd: root })) : [target];
        assert.ok(files.length > 0, `${target} matches no published files`);
        for (const file of files) {
            const data = await readFile(resolve(root, file), 'utf8');
            assert.ok(data.trim().length > 0, `${file} is empty`);
            if (target.startsWith('./locale/')) assert.doesNotThrow(() => JSON.parse(data), `${file} must contain valid locale JSON`);
        }
    });
}
await check('lib is included in package files', () => assert.ok(pkg.files?.includes('lib')));
await check('Node entry imports and exports required symbols', async () => {
    const plugin = await import(pathToFileURL(resolve(root, 'lib/index.js')).href);
    assert.equal(plugin.name, 'dsh-proxy-provider');
    assert.equal(typeof plugin.apply, 'function');
    assert.equal(typeof plugin.createProviderProxyController, 'function');
    assert.equal(typeof plugin.compileRoutingTable, 'function');
    assert.equal(typeof plugin.testProxyConnection, 'function');
});

const clientPath = resolve(root, 'lib/client.js');
const clientCode = await readFile(clientPath, 'utf8');
await check('client bundle parses', () => new vm.Script(clientCode, { filename: clientPath }));
let registration: ClientRegistration | undefined;
const sandbox = {
    window: {
        __ModuleLoader__: {
            load: (entry: ClientRegistration) => {
                registration = entry;
            }
        },
        addEventListener() {},
        removeEventListener() {}
    },
    document: {
        querySelector: () => null,
        createElement: () => ({ dataset: {}, textContent: '' }),
        head: { appendChild() {} },
        body: { appendChild() {}, removeChild() {} },
        addEventListener() {},
        removeEventListener() {}
    },
    URL,
    fetch: async () => ({
        ok: true,
        json: async () => ({
            ok: true,
            config: { profiles: [], providerBindings: {}, defaultTestUrl: 'https://check.example' },
            providers: [],
            conflicts: [],
            routes: {}
        })
    }),
    setInterval: () => 1,
    clearInterval() {},
    console
};
vm.runInNewContext(clientCode, sandbox, { filename: clientPath });
await check('one ModuleLoader registration with package id', () => {
    assert.equal(registration?.id, pkg.name);
    assert.equal(typeof registration?.factory, 'function');
});

const useTheme: DshThemeProps['useTheme'] = select => select({ active: { colorScheme: 'light' } });
if (registration) {
    const react = await import('react');
    const jsxRuntime = await import('react/jsx-runtime');
    const dom = await import('react-dom');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const client = registration.factory(id => (id === 'react' ? react : id === 'react/jsx-runtime' ? jsxRuntime : dom));
    const registrations: SlotRegistration[] = [];
    const effects: Array<() => void> = [];
    const dictionaries = new Map<string, Map<string, Readonly<Record<string, string>>>>();
    let active = 'en';
    let revision = 0;
    const translators = new Map<string, (key: string, params?: Readonly<Record<string, string | number>>) => string>();
    const effect = (setup: () => (() => void) | undefined) => {
        const cleanup = setup();
        let disposed = false;
        const dispose = () => {
            if (disposed) return;
            disposed = true;
            cleanup?.();
        };
        effects.push(dispose);
        return dispose;
    };
    const slots = {
        inject: (_slot: string, callback: () => (() => void) | undefined) => effect(callback),
        register: (options: SlotRegistration['options'], component: SlotRegistration['component']) => {
            const entry = { options, component };
            return effect(() => {
                registrations.push(entry);
                return () => {
                    const index = registrations.indexOf(entry);
                    if (index >= 0) registrations.splice(index, 1);
                };
            });
        }
    };
    const locale = {
        register(namespace: string, language: string, dictionary: Readonly<Record<string, string>>) {
            const group = dictionaries.get(namespace) ?? new Map();
            assert.ok(!group.has(language), `duplicate dictionary: ${namespace}/${language}`);
            group.set(language, dictionary);
            dictionaries.set(namespace, group);
            revision++;
            return () => {
                group.delete(language);
                if (group.size === 0) dictionaries.delete(namespace);
                revision++;
            };
        },
        bind(namespace: string) {
            const existing = translators.get(namespace);
            if (existing) return existing;
            const translate = (key: string, params?: Readonly<Record<string, string | number>>) => {
                const group = dictionaries.get(namespace);
                const message = group?.get(active)?.[key] ?? group?.get('en')?.[key] ?? key;
                return message.replace(/\{(\w+)\}/g, (match, name: string) => String(params?.[name] ?? match));
            };
            translators.set(namespace, translate);
            return translate;
        },
        getSnapshot: () => ({ active, revision })
    };
    const allowed = new Set([...(client.inject || []), 'effect', 'on']);
    const rawContext = {
        slots,
        locale,
        effect,
        on: () => () => {},
        remote: { $on: () => () => {} },
        modelDirectories: { readCatalog: async () => ({ status: 'ready', value: { routableProviders: [] } }) }
    };
    const strictContext = new Proxy(rawContext, {
        get(target, key, receiver) {
            if (typeof key === 'string' && !allowed.has(key)) throw new Error(`undeclared ctx property: ${key}`);
            return Reflect.get(target, key, receiver);
        }
    });
    await check('apply reads only injected context properties', () => client.apply(strictContext));
    await check('settings.models.provider-card is registered with keyed options', () => {
        assert.ok(registrations.some(({ options }) => options.name === 'settings.models.provider-card' && typeof options.key === 'string'));
    });
    // Дожидаемся чтения синтетических ответов клиента в контексте VM до проверки разметки.
    await new Promise<void>(done => setImmediate(done));
    await check('single keyed page without a host form; no old action, foreign package or summary output', () => {
        const pages = registrations.filter(({ options }) => options.name === 'plugins.bundle.config');
        assert.deepEqual(
            pages.map(({ options }) => options.key),
            [pkg.name]
        );
        assert.ok(
            !registrations.some(
                ({ options }) => options.name === 'plugins.detail.actions' || options.id === 'dsh-proxy-provider-settings-action'
            )
        );
        assert.equal(registrations.filter(({ options }) => options.name === 'shell.overlay').length, 1);
        const page = pages[0];
        assert.ok(page);
        const render = (view: 'summary' | 'page', pkgName?: string) => {
            const props = {
                useTheme,
                t: locale.bind(page.options.locale),
                view,
                ...(pkgName ? { subject: { kind: 'row' as const, pkg: { name: pkgName } } } : {})
            };
            return renderToStaticMarkup(react.createElement(page.component, props));
        };
        assert.equal(render('page', '@other/plugin'), '');
        assert.equal(render('summary'), '');
        const markup = render('page');
        for (const key of ['aria-label="Proxy settings"', 'Profiles', 'Routes', 'Import', 'Export', 'Add profile'])
            assert.ok(markup.includes(key), key);
        assert.ok(!markup.includes('<h2'));
        assert.ok(!markup.includes('aria-label="Close"'));
    });
    await check('localized slots use the registered dictionaries and active shell locale', () => {
        const footer = registrations.find(({ options }) => options.name === 'settings.models.footer');
        assert.ok(footer);
        const footerOptions = footer.options;
        assert.equal(footerOptions.order, 50);
        const namespace = footerOptions.locale;
        assert.equal(typeof namespace, 'string');
        assert.deepEqual([...(dictionaries.get(namespace)?.keys() ?? [])].toSorted(), ['en', 'ru']);
        assert.ok(registrations.every(({ options }) => options.locale === namespace));
        assertFooterLabel(footerOptions);
        const bound = locale.bind(namespace);
        const assertLocale = (language: string, label: string, summary: string) => {
            active = language;
            revision++;
            const seatRevision = revision;
            const injectedTranslate = (key: string, params?: Readonly<Record<string, string | number>>) => {
                assert.equal(revision, seatRevision);
                return bound(key, params);
            };
            const rendered = renderToStaticMarkup(react.createElement(footer.component, { t: injectedTranslate, useTheme }));
            assert.ok(rendered.includes('data-theme="light"'));
            assert.ok(rendered.includes(label));
            assert.ok(rendered.includes(injectedTranslate('summary', { profiles: 0, providers: 0 })));
            assert.equal(footerOptions.label(), label);
            assert.equal(injectedTranslate('summary', { profiles: 2, providers: 1 }), summary);
        };
        assertLocale('en', 'Proxy settings', '2 profile(s); 1 proxied provider(s)');
        assertLocale('ru', 'Настройки прокси', 'Профилей: 2; провайдеров через прокси: 1');
        assertLocale('en', 'Proxy settings', '2 profile(s); 1 proxied provider(s)');
    });
    const disposeAll = () => {
        while (effects.length) effects.pop()?.();
    };
    await check('unload removes registrations and dictionaries before reactivation', () => {
        const count = registrations.length;
        disposeAll();
        assert.equal(registrations.length, 0);
        assert.equal(dictionaries.size, 0);
        try {
            client.apply(strictContext);
            assert.equal(registrations.length, count);
            assert.equal(dictionaries.size, 1);
        } finally {
            disposeAll();
        }
    });
}

if (failures.length > 0) {
    console.error(failures.map(f => `FAIL ${f}`).join('\n'));
    process.exitCode = 1;
} else {
    console.log('Release verification OK for @kalex/dsh-proxy-provider');
}
