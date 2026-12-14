import { basename, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { buildThemeRules } from '../packages/dsh-core/src/theme/palettes.ts';
import { buildDirectory } from '../scripts/temporary.ts';
import { getInternalSourceAliases } from './source-aliases.ts';
import { getDshClientExternals } from './vite.externals.ts';

/**
 * Плагин оборачивания клиентского бандла в формат загрузчика модулей DSH (window.__ModuleLoader__.load).
 */
export function dshModuleLoaderPlugin(packageName: string): Plugin {
    return {
        name: 'dsh-module-loader-wrapper',
        // Только после извлечения CSS известны итоговые имена классов и путь ресурса Vite.
        generateBundle: {
            order: 'post',
            handler(_options, bundle) {
                const styles: string[] = [];
                for (const asset of Object.values(bundle)) {
                    if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue;
                    const css = typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
                    asset.source = `${buildThemeRules()}\n${css}`;
                    styles.push(`${JSON.stringify(`lib/${asset.fileName}`)}:{text:()=>${JSON.stringify(asset.source)}}`);
                }
                const meta = `meta:()=>({stylesheets:{${styles.join(',')}}})`;
                for (const chunk of Object.values(bundle)) {
                    if (chunk.type !== 'chunk' || !chunk.isEntry) continue;
                    const banner = `window.__ModuleLoader__.load({id:${JSON.stringify(packageName)},${meta},factory:(require)=>{\n'use strict';\nvar module={exports:{}},exports=module.exports;\n`;
                    chunk.code = `${banner}${chunk.code}\nreturn module.exports;}});\n`;
                }
            }
        }
    };
}

/**
 * Создает конфигурацию Vite 8 для сборки клиентского React UI плагина DSH с Oxc и React Compiler.
 */
export function createDshClientViteConfig(options: {
    readonly packageRoot: string;
    readonly packageName: string;
    readonly entry?: string;
    readonly outFile?: string;
    readonly external?: readonly (string | RegExp)[];
}): UserConfig {
    const monorepoRoot = resolve(options.packageRoot, '../..');

    return defineConfig({
        root: options.packageRoot,
        plugins: [react({ compiler: { target: '19' } }), dshModuleLoaderPlugin(options.packageName)],
        define: { 'process.env.NODE_ENV': JSON.stringify('production') },
        resolve: {
            alias: getInternalSourceAliases(monorepoRoot)
        },
        build: {
            outDir: buildDirectory('packages', basename(options.packageRoot), 'lib'),
            emptyOutDir: false,
            sourcemap: false,
            minify: 'oxc',
            target: 'es2024',
            lib: {
                entry: resolve(options.packageRoot, options.entry ?? 'src/client.tsx'),
                formats: ['cjs'],
                fileName: () => options.outFile ?? 'client.js'
            },
            rollupOptions: {
                external: getDshClientExternals(options.external)
            }
        }
    });
}

/**
 * Создает конфигурацию Vite 8 для сборки серверного (Host / Node.js) модуля плагина DSH.
 */
export function createDshHostViteConfig(options: {
    readonly packageRoot: string;
    readonly entry?: string;
    readonly outFile?: string;
    readonly external?: readonly (string | RegExp)[];
}): UserConfig {
    const monorepoRoot = resolve(options.packageRoot, '../..');

    return defineConfig({
        root: options.packageRoot,
        resolve: {
            alias: getInternalSourceAliases(monorepoRoot)
        },
        build: {
            outDir: buildDirectory('packages', basename(options.packageRoot), 'lib'),
            emptyOutDir: false,
            sourcemap: false,
            minify: false,
            target: 'node22',
            lib: {
                entry: resolve(options.packageRoot, options.entry ?? 'src/index.ts'),
                formats: ['es'],
                fileName: () => options.outFile ?? 'index.js'
            },
            rollupOptions: {
                external: [/^node:/, 'undici', ...(options.external ?? [])]
            }
        }
    });
}
