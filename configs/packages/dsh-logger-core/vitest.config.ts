import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { getInternalSourceAliases } from '../../source-aliases.ts';

import { testCache, testIsolation } from '../../vitest-temp.ts';

export default defineConfig({
    cacheDir: testCache,
    root: resolve(import.meta.dirname, '../../../packages/dsh-logger-core'),
    test: {
        ...testIsolation,
        environment: 'node',
        globals: true,
        include: ['test/**/*.{test,spec}.{ts,tsx,js,mjs}']
    },
    resolve: {
        alias: getInternalSourceAliases(resolve(import.meta.dirname, '../../..'))
    }
});
