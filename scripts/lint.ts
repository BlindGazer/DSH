import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ci from '../tsconfig.ci.json' with { type: 'json' };

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const packageManager = process.platform === 'win32' ? (process.env.npm_execpath ?? 'pnpm.exe') : 'pnpm';
// Biome не поддерживает исключения в CLI. Передаём каталоги целиком, кроме содержащих локальные инструменты демо.
const biomePaths = process.env.CI
    ? globSync(['scripts', 'configs/**/*.{ts,json}', 'packages/*/{src,test,tests}', 'packages/*/scripts/**/*.ts'], {
          cwd: rootDir,
          exclude: ci.exclude
      })
    : ['packages', 'scripts', 'configs'];
const commands: [string, string[]][] = [
    [
        'Oxlint',
        [
            'exec',
            'oxlint',
            '-c',
            'configs/oxlint.json',
            '--ignore-pattern',
            '**/lib/**',
            '--ignore-pattern',
            '**/dist/**',
            '--ignore-pattern',
            '**/node_modules/**',
            ...(process.env.CI ? ci.exclude.flatMap(pattern => ['--ignore-pattern', pattern]) : [])
        ]
    ],
    ['Biome', ['exec', 'biome', 'check', '--config-path=configs/biome.json', ...biomePaths]]
];

for (const [name, args] of commands) {
    console.log(`[lint] Running ${name}...`);
    const result = spawnSync(packageManager, args, { cwd: rootDir, stdio: 'inherit' });
    if (result.error) {
        console.error(`[lint] Failed to run ${name}: ${result.error.message}`);
        process.exitCode = 1;
        break;
    }
    if (result.status !== 0) {
        console.error(`[lint] ${name} failed with exit code ${result.status ?? 'unknown'}`);
        process.exitCode = 1;
        break;
    }
}
