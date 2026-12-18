import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

interface Manifest {
    readonly path: string;
    readonly source: string;
    readonly version: string;
}

function readManifest(root: string, path: string): Manifest {
    const file = join(root, path);
    const info = lstatSync(file);
    if (!info.isFile() || info.nlink !== 1) throw new Error(`${path}: expected a regular file`);
    const source = readFileSync(file, 'utf8');
    let data: { readonly version?: string } | null;
    try {
        data = JSON.parse(source);
    } catch {
        throw new Error(`${path}: invalid JSON`);
    }
    if (!data || typeof data.version !== 'string') throw new Error(`${path}: expected a top-level version string`);
    return { path, source, version: data.version };
}

function replaceVersion({ path, source }: Manifest, version: string): string {
    // Сохраняем формат и вложенные поля манифеста, меняя только значение версии верхнего уровня.
    let depth = 0;
    let range: { start: number; end: number } | undefined;
    for (const { 0: token, index } of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]/g)) {
        if (token === '{' || token === '[') depth++;
        else if (token === '}' || token === ']') depth--;
        else if (depth === 1 && JSON.parse(token) === 'version') {
            const rest = index + token.length;
            const match = /^(\s*:\s*)("(?:[^"\\]|\\.)*")/.exec(source.slice(rest));
            if (match?.[1] !== undefined) range = { start: rest + match[1].length, end: rest + match[0].length };
        }
    }
    if (!range) throw new Error(`${path}: could not locate the version value`);
    return `${source.slice(0, range.start)}${JSON.stringify(version)}${source.slice(range.end)}`.replace(/\r\n?/g, '\n');
}

function syncVersions(root: string, args: readonly string[]): void {
    const [mode] = args;
    if (args.length > 1 || (mode !== undefined && mode !== '--sync-only' && mode !== '--check')) {
        throw new Error('Usage: pnpm version:sync [--sync-only | --check]');
    }

    const rootManifest = readManifest(root, 'package.json');
    const [, major, minor, patch] = stableVersion.exec(rootManifest.version) ?? [];
    if (major === undefined || minor === undefined || patch === undefined) {
        throw new Error('package.json: expected a stable version (major.minor.patch)');
    }
    const packagesDir = join(root, 'packages');
    if (!lstatSync(packagesDir).isDirectory()) throw new Error('packages: expected a directory');
    const packages = readdirSync(packagesDir, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => `packages/${entry.name}/package.json`)
        .filter(path => lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined)
        .toSorted()
        .map(path => readManifest(root, path));
    if (packages.length === 0) throw new Error('No packages/*/package.json manifests found');

    const version = mode === undefined ? `${major}.${minor}.${BigInt(patch) + 1n}` : rootManifest.version;
    const mismatches = packages.filter(manifest => manifest.version !== version);
    if (mode === '--check') {
        if (mismatches.length > 0) {
            throw new Error(mismatches.map(({ path, version: current }) => `${path}: ${current} (expected ${version})`).join('\n'));
        }
        console.log(`All ${packages.length} package versions match ${version}.`);
        return;
    }

    const updates = (mode === undefined ? [rootManifest, ...mismatches] : mismatches).map(manifest => ({
        path: join(root, manifest.path),
        content: replaceVersion(manifest, version)
    }));
    for (const { path, content } of updates) writeFileSync(path, content, 'utf8');
    console.log(`Version ${version}: updated ${updates.length} manifest(s).`);
}

try {
    syncVersions(resolve(import.meta.dirname, '..'), process.argv.slice(2));
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
}
