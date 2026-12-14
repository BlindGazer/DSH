import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll } from 'vitest';
import { applyEnvironment, repository } from '../scripts/temporary.ts';

const run = process.env.DSH_TEST_RUN;
if (!run || realpathSync(run) !== run || dirname(run) !== join(repository, '.temp', 'tests')) throw new Error('Missing local Vitest run directory');
const directory = mkdtempSync(join(run, 'suite-'));
// Не используем vi.stubEnv: тесты сбрасывают свои подмены через vi.unstubAllEnvs().
applyEnvironment(directory);
Object.assign(process.env, { GIT_CEILING_DIRECTORIES: run, GIT_CONFIG_NOSYSTEM: '1' });
afterAll(() => {
    if (realpathSync(directory) !== directory) throw new Error(`Refusing to remove redirected directory: ${directory}`);
    rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
});
