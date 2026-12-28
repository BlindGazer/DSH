import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { assert, test } from 'vitest';

type RuntimeValue =
    string | boolean | number | symbol | RuntimeObject | RuntimeValue[] | ((...args: never[]) => RuntimeValue | undefined) | undefined;
interface RuntimeObject {
    [key: string]: RuntimeValue;
}
interface RuntimeClient {
    inject: string[];
    apply(context: RuntimeObject): void;
}
interface ModuleRegistration {
    id: string;
    meta(): { stylesheets: Record<string, { text(context: { asset(path: string): string }): string }> };
    factory(load: (id: string) => RuntimeObject): RuntimeClient;
}
interface PackageManifest {
    name: string;
    peerDependencies?: Record<string, string>;
    dsh: { client: { inject: string[] } };
}
function mockReactComponent(): RuntimeValue {
    return undefined;
}

interface RenderedElement extends RuntimeObject {
    tag: string;
    props: RuntimeObject;
}

const asElement = (value: RuntimeValue): RenderedElement => {
    if (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        'tag' in value &&
        typeof value.tag === 'string' &&
        'props' in value
    ) {
        return value as RenderedElement;
    }
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.tag === 'function') {
        const render = value.tag as (props: RuntimeObject) => RuntimeValue;
        return asElement(render(value.props as RuntimeObject));
    }
    throw new Error('expected a rendered element');
};

const useTheme = (select: (value: RuntimeObject) => RuntimeValue) => select({ active: { colorScheme: 'light' } });

interface SlotRegistration {
    id?: string;
    name?: string;
    key?: string;
    label?: () => string;
    locale?: string;
    component(props: RuntimeObject): RuntimeValue;
}

test('client bundle registers under the package name expected by the host', async () => {
    const root = new URL('../', import.meta.url);
    const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as PackageManifest;
    const source = await readFile(new URL('lib/client.js', root), 'utf8');
    const stylesheetPath = 'lib/dsh-agents-router.css';
    assert.equal(pkg.peerDependencies?.react, undefined);
    assert.equal(pkg.peerDependencies?.['react-dom'], undefined);
    assert.ok(!source.includes('"aria-selected"'));
    assert.ok(source.includes('rootInstructionFileNames'));
    assert.ok(source.includes('instructionDirectoryNames'));
    assert.ok(source.includes('AGENTS.md'));
    assert.ok(source.includes('.cursor'));
    assert.ok(source.includes('.claude'));
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'));
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-renderer'));
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'));
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'));
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-theme'));
    const registrations: ModuleRegistration[] = [];
    runInNewContext(source, {
        window: {
            __ModuleLoader__: { load: (entry: ModuleRegistration) => registrations.push(entry) },
            addEventListener: () => undefined,
            removeEventListener: () => undefined
        },
        process: { env: { NODE_ENV: 'production' } }
    });
    assert.equal(registrations.length, 1);
    const registration = registrations[0];
    assert.ok(registration);
    assert.equal(registration.id, pkg.name);
    const { stylesheets } = registration.meta();
    assert.deepEqual(Object.keys(stylesheets), [stylesheetPath]);
    const stylesheet = stylesheets[stylesheetPath];
    assert.ok(stylesheet);
    const styles = stylesheet.text({ asset: path => path });
    assert.equal(styles, await readFile(new URL(stylesheetPath, root), 'utf8'));
    assert.match(styles, /--dsh-ui-accent\s*:/);
    const moduleRequests = new Set<string>();
    const draft = { theme: 'dark', pollingIntervalMs: 3000, globalLogging: false };
    let memoCalls = 0;
    const reactInternals = {
        H: {
            useMemoCache(size: number) {
                memoCalls++;
                return Array.from({ length: size }, () => Symbol.for('react.memo_cache_sentinel'));
            }
        }
    };
    const client = registration.factory(id => {
        moduleRequests.add(id);
        if (id === 'react/jsx-runtime') {
            return {
                jsx: (tag: string, props: RuntimeObject) => ({ tag, props }),
                jsxs: (tag: string, props: RuntimeObject) => ({ tag, props })
            };
        }
        if (id === 'react-dom') return { createPortal: (children: RuntimeValue) => children };
        assert.equal(id, 'react');
        return {
            __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: reactInternals,
            Component: mockReactComponent,
            createContext: () => (props: RuntimeObject) => props.children,
            useContext: () => 'light',
            useId: () => 'settings-logging',
            useState: (initial?: RuntimeValue) => [initial, () => {}],
            useEffect: () => {},
            useLayoutEffect: () => {},
            useCallback: <Callback extends (...args: never[]) => RuntimeValue>(callback: Callback) => callback,
            useSyncExternalStore: (_subscribe: (callback: () => void) => () => void, getSnapshot: () => RuntimeValue) => {
                const state = getSnapshot();
                return state && typeof state === 'object' && 'settings' in state ? { ...state, settings: draft } : state;
            },
            useMemo: <Value>(fn: () => Value) => fn(),
            useRef: () => ({ current: undefined })
        };
    });
    assert.ok(moduleRequests.has('react'));
    assert.ok(moduleRequests.has('react-dom'));
    assert.ok(moduleRequests.has('react/jsx-runtime'));
    const slots: string[] = [];
    const tabs: SlotRegistration[] = [];
    // The client runner rejects reading a service that was not declared in inject.
    const dictionaries = new Map<string, RuntimeObject>();
    const disposers: Array<() => void> = [];
    let language = 'en';
    const translate = (key: string) => dictionaries.get(language)?.[key];
    const proxyTarget: RuntimeObject = {
        effect: (setup: () => () => void) => {
            disposers.push(setup());
        },
        locale: {
            register: (_namespace: string, locale: string, dictionary: RuntimeObject) => {
                dictionaries.set(locale, dictionary);
                return () => {
                    dictionaries.delete(locale);
                };
            },
            bind: () => translate
        },
        slots: {
            inject: (slot: string, callback: () => RuntimeValue) => {
                slots.push(slot);
                return callback();
            },
            register: (options: SlotRegistration, component: SlotRegistration['component']) => {
                if (options.name === 'plugins.bundle.config' && !options.key) {
                    throw new Error(`keyed slot "${options.name}" requires options.key`);
                }
                tabs.push({ ...options, component });
            }
        }
    };
    const ctx = new Proxy(proxyTarget, {
        get(target, property) {
            if (typeof property === 'string' && !client.inject.includes(property) && property !== 'effect') {
                throw new Error(`cannot get property "${property}" without inject`);
            }
            return typeof property === 'string' ? target[property] : undefined;
        }
    });
    client.apply(ctx);
    assert.deepEqual(slots, ['conversation.view', 'plugins.detail.actions', 'plugins.bundle.config', 'shell.overlay']);
    assert.equal(tabs.length, 4);
    assert.equal(tabs[3]?.id, 'agents-router-notifications');
    assert.ok(tabs.every(tab => tab.locale === 'dsh-agents-router-client'));
    const mainTab = tabs[0];
    const actionTab = tabs[1];
    const settingsTab = tabs[2];
    assert.ok(mainTab);
    assert.ok(actionTab);
    assert.ok(settingsTab);
    assert.equal(mainTab.id, 'agents-router');
    assert.ok(mainTab.label);
    assert.equal(mainTab.label(), 'Router');
    language = 'ru';
    assert.equal(mainTab.label(), 'Маршрутизатор');
    language = 'en';
    assert.equal(actionTab.id, 'agents-router-settings-action');
    const renderAction = (kind: string, name: string) => {
        const provider = actionTab.component({ t: translate, useTheme, subject: { kind, pkg: { name } } }) as RuntimeObject;
        const child = (provider.props as RuntimeObject).children as RuntimeObject;
        const render = child.tag as (props: RuntimeObject) => RuntimeValue;
        return render(child.props as RuntimeObject);
    };
    assert.isUndefined(renderAction('bundle', '@other/plugin'));
    const rowAction = renderAction('row', pkg.name);
    assert.ok(rowAction);
    const rowActionChildren = asElement(rowAction).props;
    const action = (rowActionChildren.children as RuntimeValue[])[0];
    assert.equal(settingsTab.id, 'agents-router-global-settings');
    assert.equal(settingsTab.key, pkg.name);
    const view = asElement(settingsTab.component({ t: translate, useTheme }));
    assert.equal(view.tag, 'div');
    assert.equal(view.props['data-theme'], 'dark', 'Router preference overrides the light shell');
    assert.match(String(view.props.className), /\bar-settings-root\b/);
    const [heading, content] = view.props.children as RenderedElement[];
    assert.equal(heading?.props.tabIndex, -1);
    const card = asElement(content);
    assert.isUndefined(card.props['data-theme']);
    assert.equal(card.tag, 'section');
    assert.equal(card.props.id, 'agents-router-global-settings');
    assert.include(styles, `.${String(card.props.className)}{`);
    const nodes: RenderedElement[] = [];
    const visit = (value: RuntimeValue): void => {
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        if (value && typeof value === 'object') {
            if ('tag' in value) nodes.push(value as RenderedElement);
            const props = value.props;
            if (props && typeof props === 'object' && !Array.isArray(props)) visit(props.children);
        }
    };
    visit(card);
    const form = nodes.find(node => node.tag === 'form');
    assert.ok(form);
    const fields = (form.props.children as RenderedElement[])[1];
    assert.ok(fields);
    const [row] = fields.props.children as RenderedElement[];
    assert.ok(row?.props.className);
    assert.equal(nodes.filter(node => node.props.className === row.props.className).length, 3);
    assert.include(styles, `.${String(row.props.className)}{`);
    nodes.length = 0;
    visit(asElement(action));
    const gear = nodes.find(node => node.tag === 'button');
    assert.ok(gear);
    const icon = String(gear.props.className)
        .split(' ')
        .find(name => name.includes('dsh-icon-btn'));
    assert.ok(icon && icon !== 'dsh-icon-btn');
    assert.equal(gear.props['aria-label'], 'Settings');
    assert.equal(asElement(gear.props.children).tag, 'svg');
    assert.include(styles, `.${icon}{`);
    assert.ok(memoCalls > 0, 'Compiled components must use the shared React dispatcher');
    for (const dispose of disposers) dispose();
    assert.equal(dictionaries.size, 0);
});
