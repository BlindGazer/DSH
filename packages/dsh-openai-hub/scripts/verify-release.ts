import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, glob, readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));

assert.equal(packageJson.name, '@kalex/dsh-openai-hub');
assert.equal(packageJson.author, 'gooosie');
assert.equal(packageJson.license, 'MIT');
assert.equal(packageJson.publishConfig?.access, 'public');
// Вторая копия pi-ai приводит к блокировке установки из-за сборочного скрипта protobufjs.
assert.ok(
    packageJson.peerDependencies?.['@earendil-works/pi-ai'] && !packageJson.dependencies?.['@earendil-works/pi-ai'],
    'Use the pi-ai supplied by DSH'
);

const publishFiles = packageJson.files;
assert.ok(Array.isArray(publishFiles));
for (const requiredPath of ['lib', 'cordis.patch.yml', 'README.md', 'docs', 'LICENSE', 'package.json']) {
    assert.ok(publishFiles.includes(requiredPath), `Published files must include ${requiredPath}`);
}
assert.ok(
    publishFiles.every(
        path => !/(^|\/)(?:\.git|node_modules|tests?)(?:\/|$)|appsettings\.Development\.json|(^|\/)\.env(?:\.|$)/i.test(path)
    ),
    'Published files must exclude repository metadata, dependencies, tests, and local secrets'
);
for (const requiredFile of ['README.md', 'LICENSE', 'cordis.patch.yml', 'docs/Security.md']) {
    await access(resolve(packageRoot, requiredFile));
}

const exportsMap: Record<string, string | Record<string, string>> = packageJson.exports;
const exportTargets = Object.values(exportsMap).flatMap(entry => (typeof entry === 'string' ? [entry] : Object.values(entry)));
for (const target of exportTargets) {
    if (target.includes('*')) {
        const matches = await Array.fromAsync(glob(target, { cwd: packageRoot }));
        assert.ok(matches.length > 0, `${target} must match at least one file`);
    } else {
        await access(resolve(packageRoot, target));
    }
}

execFileSync(process.execPath, ['--check', resolve(packageRoot, 'lib/index.js')]);

const libFiles = await readdir(resolve(packageRoot, 'lib'));
const assets = libFiles.includes('assets') ? await readdir(resolve(packageRoot, 'lib/assets')) : [];
assert.ok(!assets.some(file => /system-proxy|proxy-worker/.test(file)), 'OpenAI Hub must not ship proxy workers');
const host = await readFile(resolve(packageRoot, 'lib/index.js'), 'utf8');
assert.match(host, /from ["']@earendil-works\/pi-ai\/providers\/openai-codex["']/, 'Use the DSH Codex transport');
assert.ok(
    host.includes('gpt-6.3-astra') && !host.includes('@earendil-works/pi-ai/providers/openai-codex.models'),
    'Bundle the Hub Codex catalog'
);
assert.ok(
    !/ProxyMode|followHostProxy|useSystemProxy|worker_threads|from ["']undici["']/.test(host),
    'OpenAI Hub must not contain a proxy mechanism'
);

const license = await readFile(resolve(packageRoot, 'LICENSE'), 'utf8');
assert.match(license, /^MIT License\r?\n/, 'LICENSE must start with the MIT heading using LF or CRLF');

console.log('Release verification OK for @kalex/dsh-openai-hub');
