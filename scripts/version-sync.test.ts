import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { testTempDir } from '../packages/test-temp.ts';

const plugin = 'packages/example-plugin/package.json';
const library = 'packages/example-library/package.json';
const nested = 'packages/example-plugin/nested/package.json';
const preview = '1.2.0-dsh-0.4.0';
const manifest = (version: string) => `{\n\t"version": "${version}",\n\t"metadata": { "version": "2.0.9" }\n}\n`;

let root: string;
let script: string;

function write(path: string, source: string): void {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
}

function read(path: string): string {
    return readFileSync(join(root, path), 'utf8');
}

function run(...args: string[]) {
    return spawnSync(process.execPath, [script, ...args], { cwd: dirname(script), encoding: 'utf8' });
}

// Имена фикстур не начинаются с dsh-, поэтому проверяем все манифесты без запуска npm pack.
function pack(version?: string) {
    return spawnSync(process.execPath, ['scripts/pack-release.ts'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, PREVIEW_VERSION: version }
    });
}

beforeEach(() => {
    root = mkdtempSync(join(testTempDir(), 'dsh-version-sync-'));
    script = join(root, 'scripts', 'version-sync.ts');
    mkdirSync(dirname(script));
    copyFileSync(new URL('./version-sync.ts', import.meta.url), script);
    copyFileSync(new URL('./release-version.ts', import.meta.url), join(root, 'scripts/release-version.ts'));
    write('package.json', manifest('2.0.9'));
    write(plugin, manifest('2.0.8'));
    write(library, manifest('2.0.9'));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('version:sync', () => {
    test('prepares an exact stable release only from consistent input versions', () => {
        expect(run('--stable', '1.1.3').status).toBe(1);
        write(plugin, manifest('2.0.9'));
        expect(run('--stable', preview).status).toBe(1);
        expect(run('--stable', '1.1.3').status).toBe(0);
        for (const path of ['package.json', library, plugin]) expect(read(path)).toBe(manifest('1.1.3'));
    });
    test('bumps the patch and updates only top-level package versions', () => {
        write(nested, manifest('1.0.0'));
        mkdirSync(join(root, 'packages', 'not-a-package'));
        write(plugin, '{"metadata":{"version":"2.0.8"},"version":"2.0.8"}\n');

        expect(run().status).toBe(0);

        expect(read('package.json')).toBe(manifest('2.0.10'));
        expect(read(plugin)).toBe('{"metadata":{"version":"2.0.8"},"version":"2.0.10"}\n');
        expect(read(library)).toBe(manifest('2.0.10'));
        expect(read(nested)).toBe(manifest('1.0.0'));
    });

    test('copies a manually set root version without writing the root', () => {
        const rootSource = '{ "name": "example", "version": "3.1.0" }\n';
        write('package.json', rootSource);
        write(plugin, manifest('2.0.8').replaceAll('\n', '\r\n'));

        expect(run('--sync-only').status).toBe(0);

        expect(read('package.json')).toBe(rootSource);
        expect(read(plugin)).toBe(manifest('3.1.0'));
        expect(read(library)).toBe(manifest('3.1.0'));
    });

    test('check reports all mismatched versions without writing', () => {
        write(library, manifest('2.0.7'));

        const result = run('--check');

        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`${plugin}: 2.0.8 (expected 2.0.9)`);
        expect(result.stderr).toContain(`${library}: 2.0.7 (expected 2.0.9)`);
        expect(read('package.json')).toBe(manifest('2.0.9'));
        expect(read(plugin)).toBe(manifest('2.0.8'));
        expect(read(library)).toBe(manifest('2.0.7'));
    });

    test('check passes when every version matches', () => {
        write(plugin, manifest('2.0.9'));

        expect(run('--check').status).toBe(0);
    });

    test.each(['2.0.9-rc.1', '2.00.9', 'latest'])('refuses to bump an invalid stable root version (%s)', version => {
        write('package.json', manifest(version));

        const result = run();

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('expected a stable version');
        expect(read('package.json')).toBe(manifest(version));
        expect(read(plugin)).toBe(manifest('2.0.8'));
    });

    test('rejects a malformed manifest before making any updates', () => {
        write(plugin, '{');

        const result = run();

        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`${plugin}: invalid JSON`);
        expect(read('package.json')).toBe(manifest('2.0.9'));
        expect(read(library)).toBe(manifest('2.0.9'));
    });

    test('rejects duplicate top-level versions, including escaped keys, before writing', () => {
        const duplicate = '{"version":"2.0.8","ver\\u0073ion":"2.0.9"}';
        write(plugin, duplicate);
        expect(run().status).toBe(1);
        expect(read('package.json')).toBe(manifest('2.0.9'));
        expect(read(plugin)).toBe(duplicate);
    });

    test('rejects combining check and sync-only', () => {
        const result = run('--check', '--sync-only');

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Usage: pnpm version:sync');
        expect(read(plugin)).toBe(manifest('2.0.8'));
    });
});

describe('version:sync --preview', () => {
    test('updates only the top-level versions once, independent of the local patch', () => {
        write(plugin, manifest('2.0.9'));
        write(nested, manifest('1.0.0'));
        const result = run('--preview', preview);
        expect(result.status, result.stderr).toBe(0);
        for (const args of [[], ['--check'], ['--sync-only'], ['--preview', preview]]) {
            expect(run(...args).stderr).toContain('expected a stable version');
        }
        for (const path of ['package.json', library, plugin]) expect(read(path)).toBe(manifest(preview));
        expect(read(nested)).toBe(manifest('1.0.0'));
    });

    test('rejects mixed stable versions before the first write', () => {
        const result = run('--preview', preview);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`${plugin}: 2.0.8 (expected 2.0.9)`);
        expect(read('package.json')).toBe(manifest('2.0.9'));
        expect(read(library)).toBe(manifest('2.0.9'));
        expect(read(plugin)).toBe(manifest('2.0.8'));
    });

    test.each([['--preview'], ['--preview', '1.2.0'], ['--preview', '1.2.0-pr.8.42.01'], ['--preview', preview, '--check']])(
        'rejects invalid arguments %#',
        (...args) => {
            write(plugin, manifest('2.0.9'));
            expect(run(...args).status).toBe(1);
            for (const path of ['package.json', library, plugin]) expect(read(path)).toBe(manifest('2.0.9'));
        }
    );

    test('imports without bumping and accepts an explicit root', () => {
        write(plugin, manifest('2.0.9'));
        write('prepare.mjs', `import { syncVersions } from './scripts/version-sync.ts'; syncVersions('.', ['--preview', '${preview}']);`);
        const result = spawnSync(process.execPath, ['prepare.mjs'], { cwd: root, encoding: 'utf8' });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).not.toContain('2.0.10');
        expect(read('package.json')).toBe(manifest(preview));
    });
});

describe('pack-release version preflight', () => {
    beforeEach(() => {
        mkdirSync(join(root, 'scripts', 'release-project'), { recursive: true });
        for (const file of ['pack-release.ts', 'temporary.ts', 'release-content-policy.ts', 'release-project/files.ts']) {
            copyFileSync(join(import.meta.dirname, file), join(root, 'scripts', file));
        }
    });

    test('requires the exact preview in the environment, root and every package', () => {
        for (const path of ['package.json', library, plugin]) write(path, manifest(preview));
        expect(pack().status).toBe(1);
        expect(pack('1.2.0-other').status).toBe(1);
        expect(pack(preview).status).toBe(0);
        write(plugin, manifest('2.0.9'));
        expect(pack(preview).stderr).toContain(plugin);
    });

    test('accepts only strict stable versions by default and rejects invalid overrides', () => {
        write(plugin, manifest('2.0.9'));
        expect(pack().status).toBe(0);
        expect(pack('2.0.9').status).toBe(1);
        for (const path of ['package.json', library, plugin]) write(path, manifest('02.0.9'));
        expect(pack().status).toBe(1);
        expect(pack('02.0.9').status).toBe(1);
    });
});
