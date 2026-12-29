import { defineConfig } from 'vitest/config';
import rootConfig from '../../../vitest.config.ts';
import { localDemoTests } from '../../vitest-temp.ts';

// Logger использует ту же трансформацию декораторов, что и общий запуск.
export default defineConfig({
    ...rootConfig,
    test: {
        ...rootConfig.test,
        include: ['test/**/*.{test,spec}.{ts,tsx,js,mjs}', ...localDemoTests]
    }
});
