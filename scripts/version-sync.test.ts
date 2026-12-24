import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { testTempDir } from '../packages/test-temp.ts';

const plugin = 'packages/example-plugin/package.json';
const library = 'packages/example-library/package.json';
const nested = 'packages/example-plugin/nested/package.json';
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

    test('rejects combining check and sync-only', () => {
        const result = run('--check', '--sync-only');

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Usage: pnpm version:sync');
        expect(read(plugin)).toBe(manifest('2.0.8'));
    });
});
