import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { getInternalSourceAliases } from './source-aliases.ts';

const root = resolve(import.meta.dirname, '..');

export function demoConfig(name: string, port: number) {
    return defineConfig({
        root: resolve(root, 'packages', name, 'demo'),
        publicDir: resolve(root, 'packages', name, 'assets'),
        plugins: [react({ compiler: { target: '19' } })],
        resolve: { alias: getInternalSourceAliases(root) },
        server: { host: '127.0.0.1', port },
        build: { outDir: resolve(root, 'artifacts', `${name}-demo`), minify: 'oxc' }
    });
}
