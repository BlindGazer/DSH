import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as Cordis from '@deepseek-ai/cordis';
import type { DshSlotRegistrationOptions } from '@kalex/dsh-core';
import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as ReactDom from 'react-dom';
import * as ReactDomClient from 'react-dom/client';
import type { WorkspaceManagerClientContext } from '../src/client/models/WorkspaceManagerClientContext.ts';

interface ClientExports {
    readonly apply: (context: WorkspaceManagerClientContext) => void;
    readonly inject: readonly string[];
}

interface ClientStylesheet {
    readonly text: (context: { asset: (path: string) => string }) => string;
}

interface PluginRegistration {
    readonly id: string;
    readonly meta: () => { stylesheets: Record<string, ClientStylesheet> };
    readonly factory: (loadModule: (specifier: string) => object) => ClientExports;
}

interface ModuleLoader {
    readonly load: (registration: PluginRegistration) => void;
}

interface TestWindow {
    readonly __ModuleLoader__: ModuleLoader;
    readonly addEventListener: EventTarget['addEventListener'];
    readonly removeEventListener: EventTarget['removeEventListener'];
    readonly dispatchEvent: EventTarget['dispatchEvent'];
}

interface TestSandbox {
    readonly window: TestWindow;
    readonly document: { readonly baseURI: string };
    readonly fetch: typeof fetch;
    readonly URL: typeof URL;
    readonly AbortController: typeof AbortController;
}

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const registrations: PluginRegistration[] = [];
const windowEvents = new EventTarget();
const sandbox: TestSandbox = {
    URL,
    AbortController,
    document: { baseURI: 'https://demo.invalid/' },
    fetch: async () => Response.json({ ok: true, config: { enableTools: true, enableContextInjection: true, enforceReadOnly: true } }),
    window: {
        addEventListener: windowEvents.addEventListener.bind(windowEvents),
        removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
        dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents),
        __ModuleLoader__: {
            load: registration => registrations.push(registration)
        }
    }
};

runInNewContext(source, sandbox, { filename: 'client.js' });

assert.equal(registrations.length, 1);
const [registration] = registrations;
assert.ok(registration);
const { id, factory, meta } = registration;
assert.equal(id, '@kalex/dsh-workspace-manager');
assert.equal(typeof factory, 'function');

const { stylesheets } = meta();
const stylesheetPath = 'lib/dsh-workspace-manager.css';
assert.deepEqual(Object.keys(stylesheets), [stylesheetPath]);
const stylesheet = stylesheets[stylesheetPath];
assert.ok(stylesheet);
const css = stylesheet.text({ asset: path => path });
assert.match(css, /--dsh-ui-bg-modal:/);
assert.doesNotMatch(css, /\.dsh-modal-card\b/);
assert.doesNotMatch(css, /workspaceEditors/);
for (const local of [
    'dsh-modal-card',
    'folderList',
    'permissions',
    'pendingCard',
    'creationDialog',
    'destination',
    'dsh-modal-notifications'
]) {
    assert.match(css, new RegExp(`\\.[\\w-]*${local}[\\w-]*\\b`));
}
assert.match(css, /data-layout=["']?vertical/);
assert.match(css, /--workspace-dialog-max-width/);
assert.doesNotMatch(css, /\.(?:addir-|workspace-manager-vscode-|workspace-manager-features\b)/);

const sharedModules = new Map<string, object>([
    ['react', React],
    ['react/jsx-runtime', ReactJsxRuntime],
    ['react-dom', ReactDom],
    ['react-dom/client', ReactDomClient],
    ['@deepseek-ai/cordis', Cordis]
]);
const requests = new Set<string>();
const exports = factory(specifier => {
    const sharedModule = sharedModules.get(specifier);
    assert.ok(sharedModule, `Unshared client dependency: ${specifier}`);
    requests.add(specifier);
    return sharedModule;
});

assert.equal(typeof exports.apply, 'function');
assert.ok(exports.inject.includes('slots'));
assert.ok(requests.has('react'));
assert.ok(requests.has('react/jsx-runtime'));

const slots = new Set<DshSlotRegistrationOptions>();
const menus = new Set<Parameters<WorkspaceManagerClientContext['contextMenus']['register']>[0]>();
const disposers: Array<() => void> = [];
const effect: WorkspaceManagerClientContext['effect'] = setup => {
    const dispose = setup() ?? (() => undefined);
    disposers.push(dispose);
    return dispose;
};
const noop = () => undefined;
const snapshot = () => ({ active: 'en' as const, revision: 0 });
const copy = new Map<string, Readonly<Record<string, string>>>();
const unexpectedAction = () => {
    throw new Error('Unexpected action during client registration');
};
exports.apply({
    effect,
    slots: {
        inject: (_name, install) => effect(install),
        register: options => {
            slots.add(options);
            return () => slots.delete(options);
        }
    },
    contextMenus: {
        register: menu => {
            menus.add(menu);
            return () => menus.delete(menu);
        }
    },
    remoteAccess: { source: () => ({ getSnapshot: () => true, subscribe: () => noop }), whenAccess: (_action, install) => install() },
    locale: {
        bind: () => key => copy.get('en')?.[key] ?? key,
        getSnapshot: snapshot,
        getLocale: snapshot,
        subscribe: () => noop,
        register: (_namespace, locale, dictionary) => {
            copy.set(locale, dictionary);
            return () => copy.delete(locale);
        }
    },
    workspaces: { list: { getSnapshot: () => ({ items: [] }), subscribe: () => noop }, create: unexpectedAction },
    sessions: { create: unexpectedAction },
    uiWorkspace: { openSession: unexpectedAction }
});
assert.deepEqual(
    [...slots].filter(slot => slot.name === 'plugins.bundle.config').map(slot => slot.key),
    [id]
);
assert.deepEqual(
    [...slots].filter(slot => slot.name === 'settings.section').map(slot => slot.id),
    [`${id}.directories`]
);
assert.equal([...slots].filter(slot => slot.name === 'shell.overlay' && slot.id === `${id}.notifications`).length, 1);
const icons = [...slots].filter(slot => slot.name === 'contextMenu.icon');
assert.deepEqual(icons.map(icon => icon.key).toSorted(), [`${id}.branch`, `${id}.permissions`, `${id}.vscode`]);
for (const icon of icons) assert.ok(!('id' in icon));
const target = { workspaceId: 'demo', path: '/demo', displayTitle: 'Demo' };
assert.deepEqual(
    [...menus].flatMap(menu => menu.resolve(target).map(action => action.id)),
    ['permissions', 'worktree', 'vscode']
);
assert.equal(copy.get('en')?.browse, 'Browse');
assert.equal(copy.get('ru')?.browse, 'Обзор');
for (const dispose of disposers.toReversed()) dispose();
assert.equal(slots.size + menus.size + copy.size, 0);

console.log('Client bundle registers and materializes with DSH shared modules.');
