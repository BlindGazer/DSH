import { describe, expect, it } from 'vitest';
import { checkArchive, getReleaseViolation } from './release-content-policy.ts';

function inspect(files: Record<string, string>, name = 'dsh-workspace-manager') {
    return checkArchive(name, Object.keys(files), path => {
        const content = files[path];
        if (content === undefined) throw new Error(`Missing fixture: ${path}`);
        return content;
    });
}

function plugin(name = 'dsh-workspace-manager', entry = './lib/index.js') {
    const main = name === 'dsh-logger' ? './lib/plugin.js' : './lib/index.js';
    return {
        'package.json': JSON.stringify({
            name: `@kalex/${name}`,
            main,
            engines: { dsh: '>=0.3.0-rc.5' },
            dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
            exports: { '.': main, './client': { default: './lib/client.js' }, './cordis.patch.yml': './cordis.patch.yml' }
        }),
        'cordis.patch.yml': `- insert:\n    - id: ${name}\n      name: '${entry}'`,
        [main.slice(2)]: 'export {};',
        'lib/client.js': 'export {};'
    };
}

describe('archive contract', () => {
    it.each([
        ['dsh-workspace-manager', './lib/index.js'],
        ['dsh-openai-hub', '@kalex/dsh-openai-hub'],
        ['dsh-logger', '@kalex/dsh-logger']
    ])('resolves the published entry of %s', (name, entry) => {
        expect(inspect(plugin(name, entry), name).name).toBe(`@kalex/${name}`);
    });

    it.each(['>=0.3.0-rc.5', '>=0.4.0-rc.1', '>=1.0.0'])('accepts the minimum version format %s', range => {
        const files = plugin();
        const manifest = files['package.json'].replace('>=0.3.0-rc.5', range);
        expect(inspect({ ...files, 'package.json': manifest }).engines?.dsh).toBe(range);
    });

    it.each(['', '*', '^0.3.0', '0.3.0', '>=0.3', '>=0.03.0', '>=0.3.0-rc.05', '>=0.3.0 || >=0.1.0'])('rejects engine %s', range => {
        const files = plugin();
        expect(() => inspect({ ...files, 'package.json': files['package.json'].replace('>=0.3.0-rc.5', range) })).toThrow(
            'invalid plugin manifest'
        );
    });

    it.each(['{}', '{"platform":"desktop"}'])('rejects client metadata %s', client => {
        const files = plugin();
        expect(() => inspect({ ...files, 'package.json': files['package.json'].replace('{"platform":"web"}', client) })).toThrow(
            'invalid plugin manifest'
        );
    });

    it('rejects a client import that disagrees with the DSH entry', () => {
        const files = plugin();
        const manifest = files['package.json'].replace(
            '"default":"./lib/client.js"',
            '"import":"./lib/missing.js","default":"./lib/client.js"'
        );
        expect(() => inspect({ ...files, 'package.json': manifest })).toThrow('invalid client entry');
    });

    it.each(['../lib/index.js', './lib/client.js', '@kalex/dsh-logger'])('rejects wrong patch entry %s', entry => {
        expect(() => inspect(plugin('dsh-workspace-manager', entry))).toThrow('invalid Cordis entry');
    });

    it.each(['lib/index.js', 'lib/client.js', 'cordis.patch.yml'])('rejects missing %s', path => {
        const files = Object.fromEntries(Object.entries(plugin()).filter(([key]) => key !== path));
        expect(() => inspect(files)).toThrow(`missing ${path}`);
    });

    it.each(['lib/index.js', 'lib/client.js'])('rejects empty %s', path => {
        expect(() => inspect({ ...plugin(), [path]: '   \n' })).toThrow(`empty ${path}`);
    });

    it('requires additional runtime exports from the Hub manifest', () => {
        const name = 'dsh-openai-hub';
        const files = plugin(name, '@kalex/dsh-openai-hub');
        const manifest = JSON.parse(files['package.json']);
        manifest.exports['./remote'] = './lib/remote.js';
        manifest.exports['./typert'] = { default: './lib/remote.js' };
        files['package.json'] = JSON.stringify(manifest);
        expect(() => inspect(files, name)).toThrow('missing lib/remote.js');
        expect(() => inspect({ ...files, 'lib/remote.js': '' }, name)).toThrow('empty lib/remote.js');
        expect(inspect({ ...files, 'lib/remote.js': 'export {};' }, name).name).toBe('@kalex/dsh-openai-hub');
    });

    it.each(['dsh-core', 'dsh-logger-core'])('requires public declarations from %s', name => {
        const types = './lib/index.d.ts';
        const main = './lib/index.js';
        const files = {
            'package.json': JSON.stringify({ name: `@kalex/${name}`, types, main, exports: { '.': { types, default: main } } }),
            'lib/index.js': 'export {};'
        };
        expect(() => inspect(files, name)).toThrow('missing lib/index.d.ts');
        expect(() => inspect({ ...files, 'lib/index.d.ts': '' }, name)).toThrow('empty lib/index.d.ts');
        expect(inspect({ ...files, 'lib/index.d.ts': 'export {};' }, name).types).toBe(types);
        const manifest = JSON.stringify({ ...JSON.parse(files['package.json']), engines: { dsh: '>=0.3.0-rc.5' } });
        expect(() => inspect({ ...files, 'package.json': manifest, 'lib/index.d.ts': 'export {};' }, name)).toThrow('invalid library');
    });

    it('checks embedded source maps in the packed runtime', () => {
        expect(() => inspect({ ...plugin(), 'lib/client.js': '//# sourceMappingURL=client.js.map' })).toThrow('embedded source map');
    });
});

describe('release contents', () => {
    it.each([
        ['lib/index.js.map', ''],
        ['lib/index.d.ts.map', ''],
        ['lib/index.js', 'export {}; //# sourceMappingURL=data:application/json;base64,AAAA'],
        ['lib/styles.css', 'body{}/*# sourceMappingURL=styles.css.map */'],
        ['src/index.ts', ''],
        ['lib/index.ts', ''],
        ['lib/debug.txt', '']
    ])('rejects %s even in a library', (path, content) => {
        expect(getReleaseViolation('dsh-core', path, content)).toBeDefined();
    });

    it.each(['dsh-core', 'dsh-logger-core'])('allows published declarations in %s', packageName => {
        expect(getReleaseViolation(packageName, 'lib/index.d.ts')).toBeUndefined();
    });

    it('rejects declarations in a plugin', () => {
        expect(getReleaseViolation('dsh-logger', 'lib/index.d.ts')).toBeDefined();
    });
});
