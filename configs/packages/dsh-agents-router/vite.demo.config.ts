import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { getInternalSourceAliases } from '../../source-aliases.ts';

const repo = resolve(import.meta.dirname, '../../..');
const root = resolve(repo, 'packages/dsh-agents-router/demo');
const transport = resolve(root, 'src/data/api.ts');

export default defineConfig({
    root,
    plugins: [react({ compiler: true })],
    server: { host: '127.0.0.1' },
    resolve: {
        alias: {
            ...getInternalSourceAliases(repo),
            '../../utils/api.ts': transport,
            '../../../utils/api.ts': transport
        }
    }
});
