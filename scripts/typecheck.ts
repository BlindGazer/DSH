import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const packages = [
    'dsh-core',
    'dsh-logger-core',
    'dsh-logger',
    'dsh-agents-router',
    'dsh-proxy-provider',
    'dsh-openai-hub',
    'dsh-workspace-manager'
];
const target = process.argv[2];
if (target && !packages.includes(target)) throw new Error('Expected a known package name');
let failed = false;
function checkProject(label: string, config: string) {
    console.log(`[typecheck] Checking ${label}...`);
    const result = spawnSync(
        process.execPath,
        [resolve(rootDir, 'node_modules/typescript/bin/tsc'), '--noEmit', '--pretty', '-p', config],
        {
            cwd: rootDir,
            stdio: 'inherit'
        }
    );
    if (result.error) {
        console.error(`[typecheck] Failed to run ${label}: ${result.error.message}`);
        failed = true;
    } else if (result.status !== 0) {
        console.error(`[typecheck] ${label} failed with exit code ${result.status ?? 'unknown'}`);
        failed = true;
    }
}

if (!target) checkProject('workspace', process.env.CI ? 'tsconfig.ci.json' : 'tsconfig.json');
for (const packageName of target ? [target] : packages) {
    const directory = `configs/packages/${packageName}`;
    checkProject(`${packageName} source`, `${directory}/tsconfig.json`);
    if (!target) checkProject(`${packageName} tests`, `${directory}/tsconfig.test.json`);
}

if (failed) process.exitCode = 1;
else console.log('[typecheck] Source and test TypeScript checks passed without emitting files.');
