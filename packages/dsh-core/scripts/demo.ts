import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const packageRoot = resolve(import.meta.dirname, '..');
const syncResult = spawnSync(process.execPath, ['scripts/sync-demo-styles.ts'], { cwd: packageRoot, stdio: 'inherit' });
if (syncResult.error) throw syncResult.error;
if (syncResult.status !== 0) {
    process.exitCode = syncResult.status ?? 1;
} else {
    // Vite сам завершает сервер по Ctrl+C, без отдельного родительского процесса.
    process.chdir(packageRoot);
    process.argv = [
        process.execPath,
        'vite',
        '--config',
        '../../configs/packages/dsh-core/vite.demo.config.ts',
        ...process.argv.slice(2).filter(argument => argument !== '--')
    ];
    await import('../../../scripts/run-vite.ts');
}
