import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nextVersion, previewPattern, stableVersion } from './release-version.ts';

interface Manifest {
    readonly path: string;
    readonly source: string;
    readonly version: string;
    readonly start: number;
    readonly end: number;
}

function readManifest(root: string, path: string): Manifest {
    const file = join(root, path);
    const info = lstatSync(file);
    if (!info.isFile() || info.nlink !== 1) throw new Error(`${path}: expected a regular file`);
    return parseManifest(path, readFileSync(file, 'utf8'));
}

export function parseManifest(path: string, source: string): Manifest {
    let data: { readonly version?: string } | null;
    try {
        data = JSON.parse(source);
    } catch {
        throw new Error(`${path}: invalid JSON`);
    }
    if (!data || typeof data.version !== 'string') throw new Error(`${path}: expected a top-level version string`);

    // JSON.parse оставляет только последний дубликат, поэтому проверяем и исходные ключи.
    let depth = 0;
    let range: { start: number; end: number } | undefined;
    for (const { 0: token, index } of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]/g)) {
        if (token === '{' || token === '[') depth++;
        else if (token === '}' || token === ']') depth--;
        else if (depth === 1 && JSON.parse(token) === 'version') {
            const rest = index + token.length;
            const match = /^(\s*:\s*)("(?:[^"\\]|\\.)*")?/.exec(source.slice(rest));
            if (!match) continue;
            if (range || !match[2]) throw new Error(`${path}: expected a single version string`);
            range = { start: rest + match[0].length - match[2].length, end: rest + match[0].length };
        }
    }
    if (!range) throw new Error(`${path}: could not locate the version value`);
    return { path, source, version: data.version, ...range };
}

export function replaceVersion({ source, start, end, version: current }: Manifest, version: string): string {
    return current === version ? source : `${source.slice(0, start)}${JSON.stringify(version)}${source.slice(end)}`;
}

function checkBase(rootManifest: Manifest, packages: readonly Manifest[], preview?: string) {
    if (preview !== undefined) {
        if (!previewPattern.test(preview) || rootManifest.version !== preview) {
            throw new Error('package.json: expected a valid matching PREVIEW_VERSION');
        }
    } else if (!stableVersion.test(rootManifest.version)) {
        throw new Error('package.json: expected a stable version (major.minor.patch)');
    }
    if (packages.length === 0) throw new Error('No packages/*/package.json manifests found');
}

function readVersions(root: string) {
    const rootManifest = readManifest(root, 'package.json');
    const packagesDir = join(root, 'packages');
    if (!lstatSync(packagesDir).isDirectory()) throw new Error('packages: expected a directory');
    const packages = readdirSync(packagesDir, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => `packages/${entry.name}/package.json`)
        .filter(path => lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined)
        .toSorted()
        .map(path => readManifest(root, path));
    return { rootManifest, packages };
}

export function checkManifests(rootManifest: Manifest, packages: readonly Manifest[], preview?: string) {
    checkBase(rootManifest, packages, preview);
    const { version } = rootManifest;
    const mismatches = packages.filter(manifest => manifest.version !== version);
    if (mismatches.length > 0) {
        throw new Error(mismatches.map(({ path, version: current }) => `${path}: ${current} (expected ${version})`).join('\n'));
    }
}

export function checkVersions(root: string, preview?: string) {
    const manifests = readVersions(root);
    checkManifests(manifests.rootManifest, manifests.packages, preview);
    return manifests;
}

export function syncVersions(root: string, args: readonly string[]): void {
    const [mode, target] = args;
    if (mode === '--preview') {
        if (args.length !== 2 || !target || !previewPattern.test(target)) {
            throw new Error('Expected --preview VERSION (x.y.z-branch)');
        }
    } else if (mode === '--stable') {
        if (args.length !== 2 || !target || !stableVersion.test(target)) throw new Error('Expected --stable VERSION (x.y.z)');
    } else if (args.length > 1 || (mode !== undefined && mode !== '--sync-only' && mode !== '--check')) {
        throw new Error('Usage: pnpm version:sync [--sync-only | --check | --preview VERSION | --stable VERSION]');
    }

    // Предварительная сборка не должна скрывать рассинхронизацию исходных стабильных версий.
    const { rootManifest, packages } = readVersions(root);
    if (mode === '--check' || target !== undefined) checkManifests(rootManifest, packages);
    else checkBase(rootManifest, packages);
    if (mode === '--check') {
        console.log(`All ${packages.length} package versions match ${rootManifest.version}.`);
        return;
    }

    const version = target ?? (mode === '--sync-only' ? rootManifest.version : nextVersion(rootManifest.version, 'patch'));
    if (!version) throw new Error('Missing package version');
    const mismatches = packages.filter(manifest => manifest.version !== version);
    const updates = (mode === '--sync-only' ? mismatches : [rootManifest, ...mismatches]).map(manifest => ({
        path: join(root, manifest.path),
        content: replaceVersion(manifest, version).replace(/\r\n?/g, '\n')
    }));
    for (const { path, content } of updates) writeFileSync(path, content, 'utf8');
    console.log(`Version ${version}: updated ${updates.length} manifest(s).`);
}

if (import.meta.main) {
    try {
        syncVersions(resolve(import.meta.dirname, '..'), process.argv.slice(2));
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
