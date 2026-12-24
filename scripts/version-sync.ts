import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nextVersion, previewPattern, stableVersion } from './release-version.ts';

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

function readVersions(root: string, preview?: string) {
    const rootManifest = readManifest(root, 'package.json');
    if (preview !== undefined) {
        if (!previewPattern.test(preview) || rootManifest.version !== preview) {
            throw new Error('package.json: expected a valid matching PREVIEW_VERSION');
        }
    } else if (!stableVersion.test(rootManifest.version)) {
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
    return { rootManifest, packages };
}

export function checkVersions(root: string, preview?: string) {
    const manifests = readVersions(root, preview);
    const { version } = manifests.rootManifest;
    const mismatches = manifests.packages.filter(manifest => manifest.version !== version);
    if (mismatches.length > 0) {
        throw new Error(mismatches.map(({ path, version: current }) => `${path}: ${current} (expected ${version})`).join('\n'));
    }
    return manifests;
}

export function syncVersions(root: string, args: readonly string[]): void {
    const [mode, preview] = args;
    if (mode === '--preview') {
        if (args.length !== 2 || !preview || !previewPattern.test(preview)) {
            throw new Error('Expected --preview VERSION (x.y.z-pr.N.RUN.ATTEMPT)');
        }
    } else if (args.length > 1 || (mode !== undefined && mode !== '--sync-only' && mode !== '--check')) {
        throw new Error('Usage: pnpm version:sync [--sync-only | --check | --preview VERSION]');
    }

    // Предварительная сборка не должна скрывать рассинхронизацию исходных стабильных версий.
    const { rootManifest, packages } = mode === '--check' || mode === '--preview' ? checkVersions(root) : readVersions(root);
    if (mode === '--check') {
        console.log(`All ${packages.length} package versions match ${rootManifest.version}.`);
        return;
    }

    const version = preview ?? (mode === '--sync-only' ? rootManifest.version : nextVersion(rootManifest.version, 'patch'));
    if (!version) throw new Error('Missing package version');
    const mismatches = packages.filter(manifest => manifest.version !== version);
    const updates = (mode === '--sync-only' ? mismatches : [rootManifest, ...mismatches]).map(manifest => ({
        path: join(root, manifest.path),
        content: replaceVersion(manifest, version)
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
