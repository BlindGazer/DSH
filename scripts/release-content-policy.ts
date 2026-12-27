import { extname } from 'node:path';
import { parse } from 'yaml';

const declarations = new Set(['dsh-core', 'dsh-logger-core']);
const runtime = /\.(?:[cm]?js|css)$/i;
const assets = /\.(?:avif|gif|ico|jpe?g|png|svg|webp|woff2?|ttf|otf|wasm)$/i;
const metadata = /^(?:package\.json|README\.md|LICEN[CS]E(?:\.md)?|cordis\.patch\.yml)$/i;
const declaration = /\.d\.[cm]?ts$/i;
const mapComment = /\/\/[#@]\s*sourceMappingURL\s*=|\/\*[#@]\s*sourceMappingURL\s*=/;
const number = /(?:0|[1-9]\d*)/;
const minimum = new RegExp(`^>=${number.source}\\.${number.source}\\.${number.source}(?:-rc\\.${number.source})?$`);

interface ConditionalEntry {
    default?: string;
    import?: string;
    types?: string;
}

function matchesEntry(entry: string | ConditionalEntry | undefined, path: string): boolean {
    if (typeof entry === 'string') return entry === path;
    return entry?.default === path && (entry.import === undefined || entry.import === path);
}

export interface ReleaseManifest {
    readonly name: string;
    readonly version: string;
    readonly main: string;
    readonly types?: string;
    readonly exports?: Record<string, string | ConditionalEntry>;
    readonly engines?: { dsh?: string };
    readonly dsh?: { bundle?: { patch?: string }; client?: { platform?: string } };
}

export function checkPluginMinimum(manifests: Iterable<ReleaseManifest>) {
    const requirements = new Set<string>();
    for (const manifest of manifests) {
        if (manifest.engines?.dsh !== undefined) requirements.add(manifest.engines.dsh);
    }
    if (requirements.size > 1) throw new Error('Плагины требуют разные минимальные версии DSH');
}

export function checkArchive(packageName: string, files: readonly string[], read: (path: string) => string): ReleaseManifest {
    function requireFile(path: string) {
        if (!files.includes(path)) throw new Error(`${packageName}: missing ${path}`);
        const content = read(path);
        if (!content.trim()) throw new Error(`${packageName}: empty ${path}`);
        return content;
    }
    const manifest: ReleaseManifest = JSON.parse(requireFile('package.json'));
    const main = packageName === 'dsh-logger' ? './lib/plugin.js' : './lib/index.js';
    const root = manifest.exports?.['.'];
    if (manifest.name !== `@kalex/${packageName}` || manifest.main !== main || !matchesEntry(root, main)) {
        throw new Error(`${packageName}: invalid package name or entry`);
    }
    if (declarations.has(packageName)) {
        if (
            manifest.engines?.dsh !== undefined ||
            manifest.types !== './lib/index.d.ts' ||
            typeof root !== 'object' ||
            root.types !== manifest.types
        ) {
            throw new Error(`${packageName}: invalid library manifest`);
        }
    } else {
        if (
            typeof manifest.engines?.dsh !== 'string' ||
            !minimum.test(manifest.engines.dsh) ||
            manifest.dsh?.client?.platform !== 'web' ||
            manifest.types !== undefined ||
            (typeof root === 'object' && root.types !== undefined)
        ) {
            throw new Error(`${packageName}: invalid plugin manifest`);
        }
        const patch = './cordis.patch.yml';
        if (manifest.dsh?.bundle?.patch !== patch || manifest.exports?.[patch] !== patch)
            throw new Error(`${packageName}: invalid patch path`);
        const rows: { insert?: { id: string; name: string }[] }[] = parse(requireFile('cordis.patch.yml'));
        const entries = rows?.[0]?.insert;
        const name = packageName === 'dsh-logger' || packageName === 'dsh-openai-hub' ? manifest.name : main;
        if (
            !Array.isArray(rows) ||
            rows.length !== 1 ||
            !Array.isArray(entries) ||
            entries.length !== 1 ||
            entries[0]?.id !== packageName ||
            entries[0].name !== name
        ) {
            throw new Error(`${packageName}: invalid Cordis entry`);
        }
        if (!matchesEntry(manifest.exports?.['./client'], './lib/client.js')) throw new Error(`${packageName}: invalid client entry`);
    }
    // Проверяем также дополнительные точки входа, например remote и host.
    const required = new Set<string>();
    for (const entry of Object.values(manifest.exports ?? {})) {
        for (const path of typeof entry === 'string' ? [entry] : Object.values(entry)) {
            if (path.startsWith('./lib/')) required.add(path.slice(2));
        }
    }
    for (const path of required) requireFile(path);
    for (const path of files) {
        const violation = getReleaseViolation(packageName, path, isReleaseText(path) ? read(path) : '');
        if (violation) throw new Error(`${packageName}: ${path}: ${violation}`);
    }
    return manifest;
}

export function isReleaseText(path: string): boolean {
    return runtime.test(path) || declaration.test(path);
}

export function getReleaseViolation(packageName: string, path: string, content = ''): string | undefined {
    if (/\.map$/i.test(path)) return 'source map files are not allowed';
    if (mapComment.test(content)) {
        return 'embedded source map references are not allowed';
    }
    if (declaration.test(path)) {
        return declarations.has(packageName) && path.startsWith('lib/') ? undefined : 'declarations are only allowed in public libraries';
    }
    if (path.startsWith('lib/') && (runtime.test(path) || assets.test(path))) return;
    if (metadata.test(path)) return;
    if (path.startsWith('docs/') && (extname(path) === '.md' || assets.test(path))) return;
    if (path.startsWith('locale/') && extname(path) === '.json') return;
    if ((path.startsWith('assets/') || path === 'icon.svg') && assets.test(path)) return;
    return 'unexpected file in release';
}
