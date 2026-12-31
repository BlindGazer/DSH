import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { getInternalSourceAliases } from '../../source-aliases.ts';

const repo = resolve(import.meta.dirname, '../../..');
const root = resolve(repo, 'packages/dsh-agents-router/demo');
const transport = resolve(root, 'src/data/api.ts');

export default defineConfig({
    root,
    plugins: [
        react({ compiler: { target: '19' } }),
        {
            name: 'router-demo-snapshot',
            enforce: 'pre',
            transform(source, id) {
                // Только в демо график использует время снимка и не меняется при возврате фокуса.
                if (id.endsWith('/features/router/hooks/useRouterData.ts')) {
                    return source.replace('timestamp: Date.now()', 'timestamp: body.metrics.lastUpdated');
                }
                if (id.endsWith('/features/router/hooks/useRouterVisibility.ts')) {
                    // Опрос нужен для проверки переходов во время записи. Остальные сцены остаются статичными.
                    return source.replace('return visible;', "return visible && new URLSearchParams(location.search).get('poll') === 'on';");
                }
                return null;
            }
        }
    ],
    server: { host: '127.0.0.1', port: 5181 },
    resolve: {
        alias: {
            ...getInternalSourceAliases(repo),
            '../../utils/api.ts': transport,
            '../../../utils/api.ts': transport
        }
    }
});
