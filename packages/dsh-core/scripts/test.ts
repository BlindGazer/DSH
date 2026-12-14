import { resolve } from 'node:path';

process.chdir(resolve(import.meta.dirname, '..'));
process.argv.splice(2, 0, 'run', '--config', '../../configs/packages/dsh-core/vitest.config.ts');
await import('../../../scripts/run-vitest.ts');
