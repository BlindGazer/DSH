import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureScriptEnvironment } from './temporary.ts';

configureScriptEnvironment();
const { build, loadConfigFromFile } = await import('vite');

interface ClientRegistration {
    meta(): { stylesheets: Record<string, { text(context: { asset(reference: string): string }): string }> };
    factory: (load: (specifier: string) => object) => object;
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
    const loaded = await loadConfigFromFile(
        { command: 'build', mode: 'production' },
        configPath,
        undefined,
        undefined,
        undefined,
        'native'
    );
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
                    const externalIds = [...this.getModuleIds()].filter(id => this.getModuleInfo(id)?.isExternal);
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
        const output = (Array.isArray(result) ? result : [result]).flatMap(item => item.output);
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
            const sheets = registration.meta().stylesheets;
            const path = `lib/${stylesheet.fileName}`;
            assert.deepEqual(Object.keys(sheets), [path]);
            const css = sheets[path].text({ asset: reference => reference });
            assert.equal(css, stylesheet.source);
            assert.ok(css.includes('--dsh-ui-text:') && css.includes('.dsh-btn{'), `${target.name}: incomplete Core styles`);
            assert.ok(!registration.factory.toString().includes('.dsh-btn{'), `${target.name}: duplicate Core styles`);
        }
    }
}

// Build a real public helper with the production client configuration: unrelated core
// helpers must disappear, and the resulting no-op must execute without DSH or React.
const configPath = resolve(root, 'configs/packages/dsh-agents-router/vite.config.ts');
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configPath, undefined, undefined, undefined, 'native');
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
                if (id === entry) return virtualEntry;
            },
            load(id) {
                if (id === virtualEntry) return "export { NOOP_LOGGER } from '@kalex/dsh-logger-core';";
            }
        }
    ],
    build: {
        ...loaded.config.build,
        write: false,
        lib: { ...loaded.config.build.lib, entry }
    }
});
const chunks = (Array.isArray(output) ? output : [output]).flatMap(result => result.output).filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1);
const minimal = chunks[0];
assert.ok(!Object.keys(minimal.modules).some(id => /factory\.[jt]s$/.test(id)), 'unused facade/binding module must be tree-shaken');
let api: { NOOP_LOGGER: { record: (record: { event: string }) => void } } | undefined;
const window = {
    __ModuleLoader__: {
        load({ factory }) {
            api = factory(id => {
                throw new Error(`Unexpected dependency: ${id}`);
            });
        }
    }
};
new Function('window', minimal.code)(window);
assert.equal(typeof api.NOOP_LOGGER.record, 'function');
assert.equal(api.NOOP_LOGGER.record({ event: 'outside-dsh' }), undefined);
console.log('[source-graph] minimal consumer: no-op works; unrelated binding/facade implementation excluded');
