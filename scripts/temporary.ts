import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const repository = realpathSync(resolve(import.meta.dirname, '..'));

// Проверяем каждый уровень до создания следующего: recursive mkdir может пройти через junction.
export function localDirectory(...parts: string[]): string {
    let directory = repository;
    for (const part of parts) {
        if (!part || part === '.' || part === '..' || /[\\/:]/.test(part)) throw new Error(`Invalid directory name: ${part}`);
        directory = join(directory, part);
        mkdirSync(directory, { recursive: true });
        if (!lstatSync(directory).isDirectory() || relative(directory, realpathSync(directory)) !== '') {
            throw new Error(`Expected a local directory: ${directory}`);
        }
    }
    return directory;
}

// При частичной сборке Vite перезаписывает существующие файлы без очистки lib.
export function buildDirectory(...parts: string[]): string {
    const path = localDirectory(...parts);
    for (const entry of readdirSync(path, { recursive: true, withFileTypes: true })) {
        const file = join(entry.parentPath, entry.name);
        if (entry.isSymbolicLink() || (entry.isFile() && lstatSync(file).nlink !== 1)) throw new Error(`Linked build output: ${file}`);
    }
    return path;
}

export function createTemporary(kind: 'tests' | 'scripts') {
    const parent = kind === 'tests' ? localDirectory('.temp', 'tests') : localDirectory('.temp');
    const path = mkdtempSync(join(parent, 'run-'));
    const remove = () => {
        if (!lstatSync(path, { throwIfNoEntry: false })) return;
        if (relative(path, realpathSync(path)) !== '') throw new Error(`Refusing to remove redirected directory: ${path}`);
        rmSync(path, { recursive: true, force: true, maxRetries: 3 });
    };
    return { path, remove, [Symbol.dispose]: remove };
}

export function applyEnvironment(path: string) {
    const settings = localEnvironment(path);
    // Иначе Node на Windows может передать дочернему процессу старый ключ в другом регистре.
    const names = new Set(Object.keys(settings).map(key => key.toLowerCase()));
    for (const name of Object.keys(process.env)) {
        if (/^(GIT_|VITEST_FS_MODULE_CACHE_PATH$|NODE_V8_COVERAGE$|NODE_COMPILE_CACHE$)/i.test(name) || names.has(name.toLowerCase()))
            delete process.env[name];
    }
    Object.assign(process.env, settings);
}

export function configureScriptEnvironment(kind: 'tests' | 'scripts' = process.env.VITEST ? 'tests' : 'scripts') {
    const run = createTemporary(kind);
    process.once('exit', run.remove);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        process.once(signal, () => {
            if (!process.listenerCount(signal)) process.exit(signal === 'SIGINT' ? 130 : 143);
        });
    }
    applyEnvironment(run.path);
    return run.path;
}

function localEnvironment(path: string) {
    const cache = join(path, 'cache');
    return {
        TEMP: path,
        TMP: path,
        TMPDIR: path,
        HOME: path,
        USERPROFILE: path,
        APPDATA: join(path, 'roaming'),
        LOCALAPPDATA: join(path, 'local'),
        XDG_CONFIG_HOME: join(path, 'config'),
        XDG_DATA_HOME: join(path, 'data'),
        XDG_STATE_HOME: join(path, 'state'),
        XDG_CACHE_HOME: cache,
        DSH_HOME: join(path, '.dsh'),
        DSH_PROFILE_PATH: join(path, '.dsh', 'profiles', 'test'),
        pnpm_config_verify_deps_before_run: 'false',
        pnpm_config_update_notifier: 'false',
        pnpm_config_cache_dir: join(cache, 'pnpm'),
        pnpm_config_store_dir: join(path, 'store'),
        pnpm_config_state_dir: join(path, 'state'),
        npm_config_pack_destination: path,
        npm_config_cache: join(cache, 'npm'),
        npm_config_logs_dir: join(cache, 'logs'),
        GH_CONFIG_DIR: join(path, 'gh'),
        NODE_DISABLE_COMPILE_CACHE: '1'
    };
}
