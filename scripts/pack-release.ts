import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkArchive } from './release-content-policy.ts';
import { configureScriptEnvironment, localDirectory, repository } from './temporary.ts';
import { checkVersions } from './version-sync.ts';

interface PackResult {
    readonly filename: string;
    readonly name: string;
    readonly version: string;
    readonly files: readonly { readonly path: string }[];
}

const { rootManifest } = checkVersions(repository, process.env.PREVIEW_VERSION);
const staging = configureScriptEnvironment();
const output = localDirectory('artifacts', 'release');
for (const entry of readdirSync(resolve(repository, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^dsh-[a-z0-9-]+$/.test(entry.name)) continue;
    const cwd = resolve(repository, 'packages', entry.name);
    const results: PackResult[] = JSON.parse(
        execSync('npm pack --ignore-scripts --json', {
            cwd,
            encoding: 'utf8'
        })
    );
    const packed = results[0];
    if (!packed) throw new Error(`Missing archive for ${entry.name}`);
    const manifest = checkArchive(
        entry.name,
        packed.files.map(file => file.path),
        path => readFileSync(resolve(cwd, path), 'utf8')
    );
    if (
        packed.name !== `@kalex/${entry.name}` ||
        packed.version !== manifest.version ||
        packed.filename !== `kalex-${entry.name}-${manifest.version}.tgz` ||
        manifest.version !== rootManifest.version
    ) {
        throw new Error(`Unexpected archive for ${entry.name}`);
    }
    renameSync(resolve(staging, packed.filename), resolve(output, `${entry.name}.tgz`));
}
