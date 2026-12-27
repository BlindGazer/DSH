import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const sha = /^(?!0{40}$)[a-f0-9]{40}$/;

interface Event {
    action: string;
    number: number;
    pull_request: {
        number: number;
        merged: boolean;
        merge_commit_sha: string | null;
        base: { ref: string; repo: { full_name: string } };
        head: { sha: string };
    };
}

export function project(env: NodeJS.ProcessEnv, event: Event, tools: string) {
    const { GITHUB_REPOSITORY: repository, SOURCE: source, TASK: task, ARTIFACT: artifact } = env;
    const pull = event.pull_request;
    const stable = event.action === 'closed' && pull.merged === true;
    if (
        env.GITHUB_EVENT_NAME !== 'pull_request_target' ||
        !repository ||
        !/^[\w.-]+\/[\w.-]+$/.test(repository) ||
        pull.base.repo.full_name !== repository ||
        pull.base.ref !== 'main' ||
        !Number.isSafeInteger(event.number) ||
        event.number < 1 ||
        pull.number !== event.number ||
        !sha.test(tools) ||
        tools !== env.TOOLS ||
        !source ||
        !sha.test(source) ||
        (!stable && !['opened', 'reopened', 'synchronize'].includes(event.action)) ||
        source !== (stable ? pull.merge_commit_sha : pull.head.sha)
    )
        throw new Error('Не подтверждены источник, назначение или ревизия проверки');
    if (
        !task ||
        !['check', 'build', 'test', 'verify'].includes(task) ||
        !/^[1-9]\d*$/.test(env.GITHUB_RUN_ID ?? '') ||
        !/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT ?? '') ||
        artifact !== (task === 'check' ? '' : `build-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`)
    )
        throw new Error('Не подтверждены задание и имя сборки текущей попытки');
    return { repository, source, ref: stable ? 'refs/heads/main' : `refs/pull/${event.number}/head`, task };
}

// В сетевой среде pnpm получает только имена, точные версии и контрольные суммы npm.
export function registryLock(text: string) {
    const section = text.replaceAll('\r\n', '\n').split('\npackages:\n')[1]?.split('\nsnapshots:\n')[0];
    if (!section) throw new Error('Нет списка пакетов pnpm');
    const packages: Record<string, { resolution: { integrity: string }; os?: string[]; cpu?: string[]; libc?: string[] }> = {};
    const dependencies: Record<string, { specifier: string; version: string }> = {};
    const optionalDependencies: typeof dependencies = {};
    const snapshots: Record<string, object> = {};
    let count = 0;
    for (const block of section.split(/\n {2}(?=\S)/).slice(1)) {
        const entry =
            /^'?((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*@\d+\.\d+\.\d+(?:-[\w.-]+)?)'?:\n {4}resolution: \{integrity: (sha512-[a-zA-Z0-9+/]{86}==)\}(?:\n|$)/.exec(
                block
            );
        const name = entry?.[1];
        const integrity = entry?.[2];
        if (!name || !integrity || packages[name]) throw new Error('Ожидается пакет npm с фиксированной версией и SHA-512');
        // Для автономной проверки pnpm нужны метаданные даже пропущенных платформ.
        const platform: { os?: string[]; cpu?: string[]; libc?: string[] } = {};
        for (const key of ['os', 'cpu', 'libc'] as const) {
            const list = new RegExp(`\n    ${key}: \\[([a-z0-9, -]+)\\]`).exec(block)?.[1];
            if (list) platform[key] = list.split(', ');
        }
        const optional = Object.keys(platform).length > 0;
        packages[name] = { resolution: { integrity }, ...platform };
        snapshots[name] = optional ? { optional } : {};
        const group = optional ? optionalDependencies : dependencies;
        group[`dep${count++}`] = { specifier: `npm:${name}`, version: name };
    }
    if (!count) throw new Error('Нет зависимостей для Linux');
    return { lockfileVersion: '9.0', importers: { '.': { dependencies, optionalDependencies } }, packages, snapshots };
}

export function safeOutput(text: string) {
    return text
        .replaceAll('\x1b', '')
        .replaceAll(/:(?=:)/g, ': ')
        .replaceAll('##[', '# #[');
}

export function docker(args: string[], input?: Buffer) {
    const result = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    for (const log of [result.stdout, result.stderr]) if (log) console.log(safeOutput(log));
    if (result.error || result.status !== 0) throw new Error(`Не удалось выполнить docker ${args[0]}. Запуск вне изоляции запрещён`);
}

export function container(id: string, stage: 'fetch' | 'run' | 'export', path?: string) {
    const fetching = stage === 'fetch';
    const exporting = stage === 'export';
    return [
        'run',
        '--rm',
        '--pull=never',
        '--read-only',
        '--cap-drop=ALL',
        '--security-opt=no-new-privileges',
        '--user=1000:1000',
        '--pids-limit=1024',
        '--tmpfs=/tmp:rw,nosuid,nodev,size=512m',
        `--network=${fetching ? 'bridge' : 'none'}`,
        `--mount=type=volume,src=${id},dst=/home/node${exporting ? ',readonly' : ''}`,
        ...(path ? [`--mount=type=bind,src=${path},dst=${exporting ? '/result' : '/input,readonly'}`] : []),
        ...(fetching ? ['-i'] : []),
        '--entrypoint=/usr/bin/env',
        id,
        '-i',
        'HOME=/home/node',
        'PATH=/usr/local/bin:/usr/bin:/bin',
        'CI=true',
        'bash',
        '-c'
    ];
}

export function withImage(run: (id: string) => void) {
    const id = `dsh-${randomUUID()}`;
    docker(['build', '--tag', id, '-'], readFileSync(join(import.meta.dirname, 'Dockerfile')));
    try {
        docker(['volume', 'create', id]);
        try {
            run(id);
        } finally {
            docker(['volume', 'rm', id]);
        }
    } finally {
        docker(['image', 'rm', id]);
    }
}

export async function validateBuild(root: string) {
    const { checkOutput } = await import('./check-output.ts');
    const packages = join(root, 'packages');
    if (!lstatSync(packages).isDirectory() || !readdirSync(packages).length) throw new Error('Нет файлов сборки');
    for (const item of readdirSync(packages, { withFileTypes: true })) {
        const dir = join(packages, item.name);
        if (!item.isDirectory() || !/^dsh-[a-z0-9-]+$/.test(item.name) || readdirSync(dir).join() !== 'lib')
            throw new Error('В сборке разрешены только каталоги пакетов с lib');
        const lib = join(dir, 'lib');
        if (!lstatSync(lib).isDirectory() || !readdirSync(lib).length) throw new Error('Нет каталога сборки пакета');
        const directories = [lib];
        for (const directory of directories) {
            for (const file of readdirSync(directory, { withFileTypes: true })) {
                const path = join(directory, file.name);
                if (
                    /[^a-zA-Z0-9_.@+-]/.test(file.name) ||
                    /^(?:node_modules|\.git|\.github|\.cache|\.temp|\.pnpm|\.vscode)$/i.test(file.name)
                )
                    throw new Error('Недопустимое имя файла сборки');
                if (file.isDirectory()) directories.push(path);
                else if (!file.isFile() || lstatSync(path).nlink !== 1) throw new Error('Недопустимый тип файла сборки');
            }
        }
    }
    checkOutput(root);
}

async function execute(plan: ReturnType<typeof project>) {
    const { localDirectory } = await import('../temporary.ts');
    const { task, repository, source, ref } = plan;
    const input = task === 'test' || task === 'verify' ? localDirectory('.temp', 'release-input') : undefined;
    if (input) await validateBuild(input);
    const output = join(localDirectory('.temp'), 'release-output');
    const script = readFileSync(join(import.meta.dirname, 'run.sh'), 'utf8');
    withImage(id => {
        docker([...container(id, 'fetch'), script, 'prepare', 'fetch', repository, ref, source], readFileSync(import.meta.filename));
        docker([...container(id, 'run', input && join(input, 'packages')), script, 'project', task, source]);
        if (task === 'build') {
            mkdirSync(output);
            chmodSync(output, 0o777);
            docker([...container(id, 'export', output), script, 'transfer', 'export']);
        }
    });
    if (task === 'build') await validateBuild(output);
}

if (import.meta.main) {
    const mode = process.argv[2];
    if (mode === 'registry') {
        const lock = registryLock(readFileSync('../lock', 'utf8'));
        writeFileSync('pnpm-lock.yaml', JSON.stringify(lock));
        writeFileSync('package.json', '{}');
    } else {
        try {
            const path = process.env.GITHUB_EVENT_PATH;
            if (!path || (mode !== 'validate' && mode !== 'run')) throw new Error('Нет контекста задания');
            const plan = project(
                process.env,
                JSON.parse(readFileSync(path, 'utf8')),
                execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
            );
            if (mode === 'run') await execute(plan);
        } catch (error) {
            console.error(safeOutput(error instanceof Error ? error.message : 'Ошибка проверки проекта'));
            process.exitCode = 1;
        }
    }
}
