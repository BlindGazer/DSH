import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { getReleaseViolation } from './release-content-policy.ts';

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
    const manifest: { readonly version: string; readonly dsh?: { readonly bundle?: { readonly patch?: string } } } = JSON.parse(
        readFileSync(resolve(cwd, 'package.json'), 'utf8')
    );
    const packed = results[0];
    if (
        !packed ||
        packed.name !== `@kalex/${entry.name}` ||
        packed.version !== manifest.version ||
        packed.filename !== `kalex-${entry.name}-${manifest.version}.tgz` ||
        !/^\d+\.\d+\.\d+$/.test(manifest.version)
    ) {
        throw new Error(`Unexpected archive for ${entry.name}`);
    }
    const files = packed.files.map(file => file.path);
    if (!files.some(path => /^lib\/.+\.[cm]?js$/.test(path))) throw new Error(`Missing runtime JavaScript for ${entry.name}`);
    const patch = manifest.dsh?.bundle?.patch?.replace(/^\.\//, '');
    if (patch && !files.includes(patch)) throw new Error(`Missing DSH bundle patch for ${entry.name}`);
    for (const path of files) {
        const violation = getReleaseViolation(entry.name, path);
        if (violation) throw new Error(`${entry.name}: ${path}: ${violation}`);
    }
    renameSync(resolve(output, packed.filename), resolve(output, `${entry.name}.tgz`));
}
