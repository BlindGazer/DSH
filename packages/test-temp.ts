import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const tests = join(realpathSync(resolve(import.meta.dirname, '..')), '.temp', 'tests');

// При запуске без общей конфигурации Vitest лучше остановиться, чем попасть в системный Temp.
export function testTempDir(): string {
    const directory = realpathSync(tmpdir());
    if (dirname(dirname(directory)) !== tests || dirname(directory) !== process.env.DSH_TEST_RUN) {
        throw new Error('Expected an isolated .temp/tests directory');
    }
    return directory;
}
