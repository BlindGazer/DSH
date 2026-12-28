import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8'));
const jsCode = readFileSync(resolve(packageRoot, 'lib/index.js'), 'utf8');

assert.equal(pkg.name, '@kalex/dsh-core');
assert.ok(jsCode.includes('ThemedSelect'), 'lib/index.js must export ThemedSelect');
assert.ok(jsCode.includes('SwitchControl'), 'lib/index.js must export SwitchControl');
assert.ok(jsCode.includes('registerDshTheme'), 'lib/index.js must export registerDshTheme');
assert.ok(jsCode.includes('useEffectiveTheme'), 'lib/index.js must export useEffectiveTheme');
// The published ESM entry must execute without a bundler-provided require shim.
const api = await import(new URL('../lib/index.js', import.meta.url).href);
for (const name of [
    'ThemedSelect',
    'SwitchControl',
    'registerDshTheme',
    'useEffectiveTheme',
    'NotificationHost',
    'publishNotification',
    'registerNotificationHost',
    'Modal',
    'RadioCardGroup'
]) {
    assert.equal(typeof api[name], 'function', `Published export ${name} must execute as ESM`);
}
assert.ok(api.buildCoreThemeStyles().length > 0, 'compiled theme data must be present');
assert.ok(readFileSync(resolve(packageRoot, 'lib/dsh-core.css'), 'utf8').length > 0, 'compiled stylesheet must be present');

// Разные URL загружают независимые экземпляры ESM, как две клиентские сборки с собственным Core.
const other = await import(new URL('../lib/index.js?second-client', import.meta.url).href);
assert.notEqual(api.publishNotification, other.publishNotification);
const queueKey = Symbol.for('@kalex/dsh-core/notification-queue/v1');
interface TestDocument {
    [queueKey]?: { view: { entries: readonly { source: { en: string } }[] } };
}
const doc: TestDocument = {};
const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
try {
    Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
    const input = { source: 'First', severity: 'success', title: 'Saved', message: 'Settings updated.' };
    api.publishNotification(input);
    other.publishNotification({ ...input, source: 'Second' });
    assert.deepEqual(
        doc[queueKey]?.view.entries.map(entry => entry.source.en),
        ['First', 'Second']
    );
    Object.defineProperty(globalThis, 'document', { value: {}, configurable: true });
    api.publishNotification({ ...input, source: 'Other document' });
    assert.equal(doc[queueKey]?.view.entries.length, 2);
} finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
}
console.log('Release verification OK for @kalex/dsh-core');
