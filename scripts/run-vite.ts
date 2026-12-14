import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { configureScriptEnvironment, repository } from './temporary.ts';
import { checkToolArguments } from './tool-arguments.ts';

const args = process.argv.slice(2);
checkToolArguments(args, 'vite');
configureScriptEnvironment();
if (args[0] === 'build') {
    const [, flag, config, ...extra] = args;
    if (flag !== '--config' || !config || extra.length) throw new Error('Expected a fixed Vite build configuration');
    const { build } = await import('vite');
    await build({ configFile: resolve(config), configLoader: 'native' });
    if (config.endsWith('/dsh-core/vite.config.ts') || config.endsWith('/dsh-logger-core/vite.config.ts')) {
        execFileSync(
            process.execPath,
            [resolve(repository, 'node_modules/typescript/bin/tsc'), '-p', resolve(config, '..', 'tsconfig.build.json')],
            { stdio: 'inherit' }
        );
    }
} else {
    process.argv.splice(2, 0, '--configLoader=native');
    await import(new URL('../node_modules/vite/bin/vite.js', import.meta.url).href);
}
