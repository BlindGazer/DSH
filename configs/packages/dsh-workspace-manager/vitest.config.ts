import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { getInternalSourceAliases } from '../../source-aliases.ts';

import { testCache, testIsolation } from '../../vitest-temp.ts';

export default defineConfig({
    cacheDir: testCache,
    test: {
        ...testIsolation,
        environment: 'node',
        globals: true,
        isolate: false,
        include: ['tests/**/*.{test,spec}.{ts,tsx,js,mjs}']
    },
    resolve: {
        alias: getInternalSourceAliases(resolve(import.meta.dirname, '../../..'))
    }
});
