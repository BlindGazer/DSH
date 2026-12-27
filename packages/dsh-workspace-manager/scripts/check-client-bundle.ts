import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as Cordis from '@deepseek-ai/cordis';
import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as ReactDom from 'react-dom';
import * as ReactDomClient from 'react-dom/client';

interface ClientExports {
    readonly apply: (...args: object[]) => void;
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
}

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const registrations: PluginRegistration[] = [];
const windowEvents = new EventTarget();
const sandbox: TestSandbox = {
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
for (const local of ['dsh-modal-card', 'folderList', 'permissions', 'pendingCard', 'creationDialog']) {
    assert.match(css, new RegExp(`\\.[\\w-]*${local}[\\w-]*\\b`));
}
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

console.log('Client bundle registers and materializes with DSH shared modules.');
