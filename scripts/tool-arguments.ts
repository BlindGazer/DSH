import { basename, join, resolve } from 'node:path';
import { repository } from './temporary.ts';

// Пути вывода и конфигурацию задаёт проект, а не дополнительные аргументы pnpm.
export function checkToolArguments(args: readonly string[], tool: 'vite' | 'vitest') {
    const allowedConfigs = join(repository, 'configs', 'packages', basename(process.cwd()));
    let configured = false;
    for (const [index, arg] of args.entries()) {
        if (arg === '--config' && !configured) {
            const path = resolve(args[index + 1] ?? '');
            const name = basename(path);
            const valid = tool === 'vitest' ? name === 'vitest.config.ts' : /^vite\.[a-z.]+\.ts$/.test(name);
            if (valid && path === join(allowedConfigs, name)) {
                configured = true;
                continue;
            }
        }
        if (!arg.startsWith('-')) continue;
        const [flag = '', inline] = arg.split('=');
        const option = flag.replaceAll('-', '').toLowerCase();
        if (
            option === 'reporter' &&
            /^(default|agent|minimal|verbose|dot|tap|tap-flat|tree|hanging-process)$/.test(inline ?? args[index + 1] ?? '')
        )
            continue;
        if (
            /^-[cru]/.test(arg) ||
            /^(config|outputfile|outdir|assetsdir|cachedir|root|dir$|coverage|browser|benchmark|logfile|profile|inspect|manifest|ssrmanifest|open|attachmentsdir|experimental|execargv|snapshotdir|fsmodulecachepath|reporter|api|typecheck|update|clearcache)/.test(
                option
            )
        ) {
            throw new Error(`Project scripts do not allow overriding ${flag}`);
        }
    }
}
