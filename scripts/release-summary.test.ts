import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createTemporary } from './temporary.ts';

test('результаты дописываются в сводку и журнал, но тесты не загрязняют сводку запуска', () => {
    using tmp = createTemporary('tests');
    const path = join(tmp.path, 'summary.md');
    const script = `import { report } from './scripts/release-summary.ts'; report('Начало'); report('Итог');`;
    for (const vitest of ['', 'true']) {
        const log = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
            encoding: 'utf8',
            env: { ...process.env, VITEST: vitest, GITHUB_STEP_SUMMARY: path }
        });
        expect(log.trim().split(/\r?\n/)).toEqual(['Начало', 'Итог']);
        expect(readFileSync(path, 'utf8')).toBe('Начало\n\nИтог\n\n');
    }
});
