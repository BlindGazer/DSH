import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { buildDirectory, configureScriptEnvironment } from '../../../scripts/temporary.ts';
import { getInternalSourceAliases } from '../../source-aliases.ts';

const root = resolve(import.meta.dirname, '../../..');

export default defineConfig({
    root: resolve(root, 'packages/dsh-openai-hub/demo'),
    plugins: [react({ compiler: { target: '19' } })],
    resolve: { alias: getInternalSourceAliases(root) },
    server: { host: '127.0.0.1', port: 5182 },
    cacheDir: configureScriptEnvironment(),
    build: { outDir: buildDirectory('artifacts', 'hub-demo'), minify: 'oxc' }
});
