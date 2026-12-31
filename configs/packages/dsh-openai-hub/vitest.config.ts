import { defineConfig } from 'vitest/config';
import rootConfig from '../../../vitest.config.ts';
import { localDemoTests } from '../../vitest-temp.ts';

// При отдельном запуске Hub тоже нужна трансформация декораторов удаленного сервиса.
export default defineConfig({
    ...rootConfig,
    test: {
        ...rootConfig.test,
        include: ['test/**/*.{test,spec}.{ts,tsx,js,mjs}', ...localDemoTests]
    }
});
