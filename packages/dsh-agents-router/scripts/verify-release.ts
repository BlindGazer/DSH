import assert from 'node:assert/strict';
import { glob, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import {
    assertDetailAction,
    type ClientRegistration,
    createReleaseChecks,
    type SlotRegistration
} from '../../../scripts/release-checks.ts';
import type manifest from '../package.json';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const pkg: typeof manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const patch = await readFile(resolve(root, 'cordis.patch.yml'), 'utf8');
const { check, failures } = createReleaseChecks();

const targets = new Set<string>();
for (const entry of Object.values(pkg.exports || {})) {
    if (typeof entry === 'string') targets.add(entry);
    else if (entry && typeof entry === 'object')
        for (const target of Object.values(entry)) if (typeof target === 'string') targets.add(target);
}
for (const match of patch.matchAll(/name:\s*["']?\.\/([^\s"']+)/g)) targets.add(`./${match[1]}`);
for (const target of targets) {
    await check(`non-empty ${target}`, async () => {
        const files = target.includes('*') ? await Array.fromAsync(glob(target, { cwd: root })) : [target];
        assert.ok(files.length > 0, `${target} matches no published files`);
        for (const file of files) {
            const contents = await readFile(resolve(root, file), 'utf8');
            assert.ok(contents.trim().length, `${file} is empty`);
            if (target.startsWith('./locale/')) assert.doesNotThrow(() => JSON.parse(contents), `${file} must contain valid locale JSON`);
        }
    });
}
await check('lib is included in package files', () => assert.ok(pkg.files?.includes('lib')));
await check('Node entry imports and matches package exports and Cordis patch', async () => {
    const entry = pkg.exports?.['.']?.default;
    assert.equal(entry, pkg.main);
    const patchEntries = [...patch.matchAll(/name:\s*["']?\.\/([^\s"']+)/g)].map(match => `./${match[1]}`);
    assert.ok(patchEntries.includes(entry), `Cordis patch must target ${entry}`);
    const plugin = await import(pathToFileURL(resolve(root, entry)).href);
    assert.equal(plugin.name, 'dsh-agents-router');
    assert.equal(typeof plugin.apply, 'function');
    assert.ok(Array.isArray(plugin.inject));
});

const clientPath = resolve(root, 'lib/client.js');
const clientCode = await readFile(clientPath, 'utf8');
await check('client bundle parses', () => new vm.Script(clientCode, { filename: clientPath }));
let registration: ClientRegistration | undefined;
const windowEvents = new EventTarget();
const sandbox = {
    window: {
        addEventListener: windowEvents.addEventListener.bind(windowEvents),
        removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
        dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents),
        __ModuleLoader__: {
            load: (entry: ClientRegistration) => {
                registration = entry;
            }
        }
    },
    URL,
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    console
};
vm.runInNewContext(clientCode, sandbox, { filename: clientPath });
await check('exactly one ModuleLoader registration uses package id', () => {
    assert.equal(registration?.id, pkg.name);
    assert.equal(typeof registration?.factory, 'function');
});

if (registration) {
    const react = await import('react');
    const jsxRuntime = await import('react/jsx-runtime');
    const dom = await import('react-dom');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const client = registration.factory(id => (id === 'react' ? react : id === 'react/jsx-runtime' ? jsxRuntime : dom));
    const registrations: SlotRegistration[] = [];
    const rawContext = {
        effect: (setup: () => () => void) => setup(),
        locale: { register: () => () => {}, bind: () => (key: string) => key },
        slots: {
            inject: (_slot: string, callback: () => () => void) => callback(),
            register: (options: SlotRegistration['options'], component: SlotRegistration['component']) => {
                registrations.push({ options, component });
                return () => {};
            }
        }
    };
    const allowed = new Set(client.inject || []);
    const strictContext = new Proxy(rawContext, {
        get(target, key, receiver) {
            if (typeof key === 'string' && !allowed.has(key) && key !== 'effect') throw new Error(`undeclared ctx property: ${key}`);
            return Reflect.get(target, key, receiver);
        }
    });
    await check('client context dependencies match declared inject', () => {
        assert.deepEqual([...allowed].toSorted(), ['locale', 'slots', 'theme']);
        assert.ok(pkg.dsh.client.inject.every(id => typeof id === 'string'));
    });
    await check('apply reads only injected context properties', () => client.apply(strictContext));
    await check('three settings entries and a single localized notification host', () => {
        for (const name of ['plugins.bundle.config', 'plugins.detail.actions', 'conversation.view', 'shell.overlay']) {
            const entries = registrations.filter(({ options }) => options.name === name);
            assert.equal(entries.length, 1, name);
            assert.equal(entries[0]?.options.locale, 'dsh-agents-router-client');
            if (name === 'plugins.bundle.config') assert.equal(entries[0]?.options.key, pkg.name);
        }
    });
    await check('plugin detail action filters unrelated bundles', () => {
        const action = registrations.find(({ options }) => options.name === 'plugins.detail.actions')?.component;
        assertDetailAction(action);
        const element = react.createElement(action, {
            useTheme: select => select({ active: { colorScheme: 'light' } }),
            subject: { kind: 'bundle', pkg: { name: '@unrelated/plugin' } }
        });
        assert.equal(renderToStaticMarkup(element), '');
    });
}

if (failures.length) {
    console.error(failures.map(failure => `FAIL ${failure}`).join('\n'));
    process.exitCode = 1;
} else console.log('Release verification OK');
