import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkArchive } from './release-content-policy.ts';

interface PackResult {
    readonly filename: string;
    readonly name: string;
    readonly version: string;
    readonly files: readonly { readonly path: string }[];
}

const output = resolve('artifacts/release');
mkdirSync(output, { recursive: true });
for (const entry of readdirSync('packages', { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^dsh-[a-z0-9-]+$/.test(entry.name)) continue;
    const cwd = resolve('packages', entry.name);
    const results: PackResult[] = JSON.parse(
        execSync('npm pack --ignore-scripts --json', {
            cwd,
            encoding: 'utf8',
            env: { ...process.env, npm_config_pack_destination: output }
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
        !/^\d+\.\d+\.\d+$/.test(manifest.version)
    ) {
        throw new Error(`Unexpected archive for ${entry.name}`);
    }
    renameSync(resolve(output, packed.filename), resolve(output, `${entry.name}.tgz`));
}
