import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cacheDir = new URL('../node_modules/dsh-github-styles/', import.meta.url);
const apiUrl = 'https://api.github.com/repos/deepseek-ai/deepseek-harness/contents/packages/client/ui-theme/src/styles?ref=master';
const rawBase = 'https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/master/packages/client/ui-theme/src/styles/';
const styleNames = [
    'base.css',
    'corner-shape.css',
    'design-platform.css',
    'focus.css',
    'gradient-shadow-text.css',
    'onboarding.css',
    'scrollbar.css',
    'shiki.css',
    'brand-font.css'
];
const manifestName = 'manifest.json';

async function fetchText(url: string) {
    const response = await fetch(url, {
        headers: { 'User-Agent': 'dsh-core-demo' }
    });
    if (!response.ok) throw new Error(`GitHub request failed: ${response.status} ${url}`);
    return response.text();
}

async function readManifest() {
    try {
        return JSON.parse(await readFile(new URL(manifestName, cacheDir), 'utf8'));
    } catch {
        return undefined;
    }
}

const cachedManifest = await readManifest();
let remoteFiles: { name: string; sha: string }[];
try {
    remoteFiles = JSON.parse(await fetchText(apiUrl));
} catch (error) {
    if (cachedManifest) {
        const message = typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;
        console.warn(`[dsh-core demo] GitHub unavailable, using cached DSH styles (${message})`);
        process.exit(0);
    }
    throw error;
}

const remoteSha = Object.fromEntries(remoteFiles.filter(file => styleNames.includes(file.name)).map(file => [file.name, file.sha]));
const unchanged = cachedManifest && styleNames.every(name => cachedManifest.files?.[name] === remoteSha[name]);
if (unchanged) {
    console.log('[dsh-core demo] DSH styles are up to date');
    process.exit(0);
}

// Core и Router могут запускаться одновременно. Не удаляем общий кэш и публикуем манифест последним.
await mkdir(cacheDir, { recursive: true });
const temporaryDir = await mkdtemp(fileURLToPath(new URL('.sync-', cacheDir)));
try {
    for (const name of styleNames) {
        const content = await fetchText(`${rawBase}${name}`);
        await writeFile(join(temporaryDir, name), content, 'utf8');
    }
    const manifest = { source: 'https://github.com/deepseek-ai/deepseek-harness', ref: 'master', files: remoteSha };
    await writeFile(join(temporaryDir, manifestName), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    for (const name of [...styleNames, manifestName]) {
        await rename(join(temporaryDir, name), new URL(name, cacheDir));
    }
} finally {
    await rm(temporaryDir, { recursive: true, force: true });
}
console.log(`[dsh-core demo] Updated ${styleNames.length} DSH style files from master`);
