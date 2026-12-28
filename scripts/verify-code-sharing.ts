import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, loadConfigFromFile } from 'vite';

interface ClientRegistration<T = object> {
    meta(): { stylesheets: Record<string, { text(context: { asset(reference: string): string }): string }> };
    factory: (load: (specifier: string) => object) => T;
}

function buildOutput(result: Awaited<ReturnType<typeof build>>) {
    if (Array.isArray(result)) return result.flatMap(item => item.output);
    assert.ok('output' in result, 'Expected a single build, not a watcher');
    return result.output;
}

function checkNotificationModules(name: string, modules: string[]) {
    for (const source of ['NotificationHost.tsx', 'notificationQueue.ts']) {
        const path = `/packages/dsh-core/src/components/Notification/${source}`;
        assert.equal(modules.filter(id => id.endsWith(path)).length, 1, `${name}: expected one shared ${source}`);
    }
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const consumers = ['dsh-agents-router', 'dsh-proxy-provider', 'dsh-openai-hub', 'dsh-workspace-manager'];
const targets = consumers.flatMap(name => [
    { name, side: 'host', config: 'vite.config.host.ts' },
    { name, side: 'client', config: 'vite.config.ts' }
]);
targets.push(
    { name: 'dsh-core', side: 'client', config: 'vite.config.ts' },
    { name: 'dsh-logger', side: 'host', config: 'vite.config.ts' },
    { name: 'dsh-logger', side: 'client', config: 'vite.client.config.ts' },
    { name: 'dsh-logger-core', side: 'shared', config: 'vite.config.ts' }
);

for (const target of targets) {
    const configPath = resolve(root, 'configs/packages', target.name, target.config);
    const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configPath);
    assert.ok(loaded, configPath);
    let checked = false;
    const result = await build({
        ...loaded.config,
        configFile: false,
        logLevel: 'warn',
        plugins: [
            ...(loaded.config.plugins ?? []),
            {
                name: 'verify-internal-source-graph',
                generateBundle(_options, bundle) {
                    const chunks = Object.values(bundle).filter(output => output.type === 'chunk');
                    const modules = chunks.flatMap(chunk => Object.keys(chunk.modules)).map(id => id.replaceAll('\\', '/'));
                    // Rolldown не предоставляет isExternal. Внутренние чанки есть в этом же наборе файлов.
                    const externalIds = chunks
                        .flatMap(chunk => [...chunk.imports, ...chunk.dynamicImports])
                        .filter(id => !Object.hasOwn(bundle, id));
                    if (target.name === 'dsh-openai-hub' && target.side === 'host') {
                        for (const peer of ['dsh-credentials', 'dsh-llm', 'dsh-llm-pi-ai', 'dsh-typert-protocol']) {
                            assert.ok(
                                chunks.some(chunk => chunk.imports.includes(`@deepseek-ai/${peer}`)),
                                `Hub must reuse the host ${peer}`
                            );
                            assert.ok(!modules.some(id => id.includes(`/@deepseek-ai/${peer}/`)), `Hub bundles a second ${peer}`);
                        }
                    }
                    for (const id of externalIds) {
                        assert.ok(!id.startsWith('@kalex/dsh-'), `${target.name}: unresolved internal external ${id}`);
                        assert.ok(!id.replaceAll('\\', '/').includes('/packages/'), `${target.name}: external sibling source ${id}`);
                    }
                    if (target.name === 'dsh-logger' && target.side === 'host') {
                        for (const file of ['sanitize', 'redaction']) {
                            assert.ok(
                                modules.some(id => id.endsWith(`/packages/dsh-logger/src/shared/${file}.ts`)),
                                `Logger must own ${file}`
                            );
                        }
                    }
                    for (const id of modules) {
                        assert.ok(!/\/packages\/dsh-[^/]+\/demo\//.test(id), `${target.name}: demo code in ${target.side} ${id}`);
                        if (id.includes('/packages/dsh-logger-core/')) {
                            assert.match(
                                id,
                                /\/dsh-logger-core\/src\/(?:index|factory|types)\.ts$/,
                                `Unexpected logger-core implementation: ${id}`
                            );
                        }
                        assert.ok(!/\/packages\/dsh-[^/]+\/lib\//.test(id), `${target.name}: consumes generated internal code ${id}`);
                        if (consumers.includes(target.name)) {
                            assert.ok(!id.includes('/packages/dsh-logger/'), `${target.name}: bundles logger implementation ${id}`);
                        }
                        if (target.side === 'client') {
                            assert.ok(!/\/packages\/dsh-[^/]+\/src\/host\//.test(id), `${target.name}: Host code in client ${id}`);
                        }
                        if (target.side === 'host') {
                            assert.ok(!/\/packages\/dsh-[^/]+\/src\/client\//.test(id), `${target.name}: Client code in Host ${id}`);
                        }
                        if (target.side === 'shared') {
                            assert.ok(id.includes('/packages/dsh-logger-core/src/'), `logger-core: non-core module ${id}`);
                        }
                    }
                    if (target.side === 'client' || target.side === 'shared') {
                        assert.ok(!externalIds.some(id => id.startsWith('node:')), `${target.name}: Node external in browser-safe graph`);
                    }
                    if (target.side === 'client') {
                        for (const id of modules) {
                            assert.ok(
                                !/\/node_modules\/(?:react-dom\/|react\/(?!compiler-runtime\.js|cjs\/react-compiler-runtime\.production\.js))/.test(
                                    id
                                ),
                                `${target.name}: embedded React module ${id}`
                            );
                        }
                        if (target.name !== 'dsh-core') {
                            checkNotificationModules(target.name, modules);
                            assert.ok(
                                modules.some(id => id.endsWith('/react/cjs/react-compiler-runtime.production.js')),
                                `${target.name}: missing compiler helper`
                            );
                            assert.ok(
                                !chunks.some(chunk => chunk.imports.includes('react/compiler-runtime')),
                                `${target.name}: compiler helper unavailable in DSH`
                            );
                        }
                        assert.ok(
                            modules.some(id => id.includes('/packages/dsh-core/src/')),
                            `${target.name}: required Core sources missing`
                        );
                    }
                    if (target.side === 'shared') assert.equal(externalIds.length, 0, 'logger-core must have no runtime dependencies');
                    console.log(`[source-graph] ${target.name}/${target.side}: ${modules.length} rendered modules; no internal externals`);
                    checked = true;
                }
            }
        ],
        build: { ...loaded.config.build, write: false }
    });
    assert.ok(checked, `${target.name}: no output graph inspected`);
    if (target.side === 'client') {
        // Vite finalizes extracted CSS after ordinary generateBundle hooks.
        const output = buildOutput(result);
        const stylesheet = output.find(item => item.type === 'asset' && item.fileName.endsWith('.css'));
        assert.ok(stylesheet?.type === 'asset' && stylesheet.source.length > 0, `${target.name}: required stylesheet missing`);
        if (target.name !== 'dsh-core') {
            const entry = output.find(item => item.type === 'chunk' && item.isEntry);
            assert.ok(entry?.type === 'chunk');
            const registrations: ClientRegistration[] = [];
            new Function('window', entry.code)({
                __ModuleLoader__: { load: (registration: ClientRegistration) => registrations.push(registration) }
            });
            assert.equal(registrations.length, 1);
            const [registration] = registrations;
            assert.ok(registration);
            const sheets = registration.meta().stylesheets;
            const path = `lib/${stylesheet.fileName}`;
            assert.deepEqual(Object.keys(sheets), [path]);
            const sheet = sheets[path];
            assert.ok(sheet);
            const css = sheet.text({ asset: reference => reference });
            assert.equal(css, stylesheet.source);
            const button = /\.[\w-]*dsh-btn[\w-]*\{/;
            assert.ok(css.includes('--dsh-ui-text:') && button.test(css), `${target.name}: incomplete Core styles`);
            assert.doesNotMatch(css, /\.dsh-btn\b/, `${target.name}: global Core button`);
            assert.doesNotMatch(registration.factory.toString(), button, `${target.name}: duplicate Core styles`);
        }
    }
}

// Демо подключают настоящие компоненты клиента, но не реализацию Host.
for (const { name } of targets.filter(target => target.side === 'client')) {
    const filename = name === 'dsh-core' || name === 'dsh-agents-router' ? 'vite.demo.config.ts' : 'vite.config.demo.ts';
    const configFile = resolve(root, 'configs/packages', name, filename);
    const output = buildOutput(
        await build({
            configFile,
            logLevel: 'warn',
            build: { write: false },
            plugins: [
                {
                    name: 'offline-demo-styles',
                    enforce: 'pre',
                    transform(code, id) {
                        if (!id.endsWith('/packages/dsh-core/demo/src/dsh-github-styles.css?inline')) return;
                        // Стили оболочки скачиваются только при запуске демо. В CI проверяем локальный CSS без этого кэша.
                        return code.replaceAll(/^@import url\("\.\.\/\.\.\/node_modules\/dsh-github-styles\/[\w-]+\.css"\);$/gm, '');
                    }
                }
            ]
        })
    );
    const modules = output.flatMap(file => (file.type === 'chunk' ? Object.keys(file.modules) : [])).map(id => id.replaceAll('\\', '/'));
    checkNotificationModules(`${name}/demo`, modules);
    if (name !== 'dsh-core')
        assert.ok(
            modules.some(id => id.includes(`/packages/${name}/src/client/`)),
            `${name}: missing client in demo`
        );
    for (const id of modules) assert.ok(!/\/packages\/dsh-[^/]+\/src\/host\//.test(id), `${name}: Host code in demo ${id}`);
    console.log(`[source-graph] ${name}/demo: ${modules.length} rendered modules; no Host code`);
}

// Build a real public helper with the production client configuration: unrelated core
// helpers must disappear, and the resulting no-op must execute without DSH or React.
const configPath = resolve(root, 'configs/packages/dsh-agents-router/vite.config.ts');
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configPath);
assert.ok(loaded);
const entry = resolve(root, 'packages/dsh-agents-router/.logger-minimal-consumer.js');
const virtualEntry = '\0logger-minimal-consumer';
const output = await build({
    ...loaded.config,
    configFile: false,
    logLevel: 'warn',
    plugins: [
        ...(loaded.config.plugins ?? []),
        {
            name: 'logger-minimal-consumer',
            resolveId(id) {
                return id === entry ? virtualEntry : null;
            },
            load(id) {
                return id === virtualEntry ? "export { NOOP_LOGGER } from '@kalex/dsh-logger-core';" : null;
            }
        }
    ],
    build: {
        ...loaded.config.build,
        write: false,
        lib: { ...loaded.config.build?.lib, entry }
    }
});
const chunks = buildOutput(output).filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1);
const minimal = chunks[0];
assert.ok(minimal);
assert.ok(!Object.keys(minimal.modules).some(id => /factory\.[jt]s$/.test(id)), 'unused facade/binding module must be tree-shaken');
interface MinimalApi {
    NOOP_LOGGER: { record: (record: { event: string }) => void };
}
let api: MinimalApi | undefined;
const window = {
    __ModuleLoader__: {
        load({ factory }: ClientRegistration<MinimalApi>) {
            api = factory(id => {
                throw new Error(`Unexpected dependency: ${id}`);
            });
        }
    }
};
new Function('window', minimal.code)(window);
assert.ok(api);
assert.equal(typeof api.NOOP_LOGGER.record, 'function');
assert.equal(api.NOOP_LOGGER.record({ event: 'outside-dsh' }), undefined);
console.log('[source-graph] minimal consumer: no-op works; unrelated binding/facade implementation excluded');
