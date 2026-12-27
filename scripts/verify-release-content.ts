import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkArchive, checkPluginMinimum, type ReleaseManifest } from './release-content-policy.ts';
import { checkOutput } from './release-project/check-output.ts';
import { configureScriptEnvironment, repository } from './temporary.ts';

interface PackResult {
    readonly files: readonly { readonly path: string }[];
}

configureScriptEnvironment();
const packagesDir = resolve(repository, 'packages');
const manifests: ReleaseManifest[] = [];

checkOutput(repository);
for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('dsh-')) continue;
    const packageDir = resolve(packagesDir, entry.name);
    const pack = spawnSync('npm pack --dry-run --json --ignore-scripts', {
        cwd: packageDir,
        encoding: 'utf8',
        shell: true
    });
    if (pack.error) throw pack.error;
    if (pack.status !== 0) throw new Error(`Cannot list the npm archive for ${entry.name}: ${pack.stderr}`);
    const archives: PackResult[] = JSON.parse(pack.stdout);
    const files = archives[0]?.files.map(file => file.path) ?? [];
    manifests.push(checkArchive(entry.name, files, path => readFileSync(resolve(packageDir, path), 'utf8')));
}
checkPluginMinimum(manifests);
console.log('Build output and npm archive contents passed the release policy.');
