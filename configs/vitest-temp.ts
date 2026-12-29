import { join } from 'node:path';
import { configureScriptEnvironment } from '../scripts/temporary.ts';

// Владелец каталога - процесс Vitest. При ошибке сбора afterAll в воркере не гарантирован.
const run = configureScriptEnvironment('tests');
// В CI встроенный репортёр Vitest иначе дописывает отчёт в файл раннера.
delete process.env.GITHUB_STEP_SUMMARY;
export const testCache = join(run, 'vite');
export const localDemoTests = process.env.CI ? [] : ['{demo,examples}/**/*.{test,spec}.{ts,tsx}'];
export const testIsolation = {
    fsModuleCachePath: join(run, 'modules'),
    attachmentsDir: join(run, 'attachments'),
    env: { DSH_TEST_RUN: run },
    setupFiles: [join(import.meta.dirname, 'test-setup.ts')]
};
