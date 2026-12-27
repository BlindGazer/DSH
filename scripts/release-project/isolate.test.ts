import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { Header } from 'tar';
import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { createTemporary, repository } from '../temporary.ts';
import { container, project, registryLock, safeOutput, validateBuild } from './isolate.ts';

const tools = 'a'.repeat(40);
const source = 'b'.repeat(40);
const merged = 'c'.repeat(40);
const env = {
    GITHUB_EVENT_NAME: 'pull_request_target',
    GITHUB_REPOSITORY: 'example/project',
    GITHUB_RUN_ID: '8',
    GITHUB_RUN_ATTEMPT: '2',
    SOURCE: source,
    TOOLS: tools,
    TASK: 'build',
    ARTIFACT: 'build-8-2'
};
const event = {
    action: 'synchronize',
    number: 17,
    pull_request: {
        number: 17,
        base: { ref: 'main', repo: { full_name: 'example/project' } },
        head: { sha: source },
        merged: false,
        merge_commit_sha: null
    }
};

test('проверяет вершину запроса или точный результат слияния и номер попытки', () => {
    expect(project(env, event, tools).ref).toBe('refs/pull/17/head');
    const closed = { ...event, action: 'closed', pull_request: { ...event.pull_request, merged: true, merge_commit_sha: merged } };
    expect(project({ ...env, SOURCE: merged }, closed, tools).ref).toBe('refs/heads/main');
    expect(() => project(env, closed, tools)).toThrow();
    expect(() => project(env, event, source)).toThrow();
    for (const change of [
        { SOURCE: tools },
        { TASK: 'verify; push' },
        { ARTIFACT: 'build-8-1' },
        { GITHUB_REPOSITORY: 'bad/path/../project' }
    ])
        expect(() => project({ ...env, ...change }, event, tools)).toThrow();
});

test('проект работает без сети, полномочий, записи во вход и доступа к каталогу инструментов', () => {
    const run = container('image', 'run', '/build');
    expect(run).toEqual(
        expect.arrayContaining(['--network=none', '--user=1000:1000', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges'])
    );
    expect(run.filter(arg => arg.startsWith('--mount'))).toEqual([
        '--mount=type=volume,src=image,dst=/home/node',
        '--mount=type=bind,src=/build,dst=/input,readonly'
    ]);
    expect(container('image', 'export', '/out')).toContain('--mount=type=volume,src=image,dst=/home/node,readonly');
    expect(container('image', 'fetch').join(' ')).not.toContain('type=bind');
    expect(safeOutput('::error::test\r##[error]:::stop-commands::x\n:\x1b:error::')).not.toMatch(/::|##\[/);
});

test('без Docker не запускает команды проекта на исполнителе', () => {
    using work = createTemporary('tests');
    const result = spawnSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `import {withImage} from '${new URL('./isolate.ts', import.meta.url).href}'; withImage(() => console.log('outside'));`
        ],
        {
            cwd: work.path,
            env: { PATH: work.path },
            encoding: 'utf8'
        }
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('вне изоляции запрещён');
    expect(result.stdout).not.toContain('outside');
});

test('загружает только фиксированные зависимости npm для Linux, без настроек ветки', () => {
    const raw = readFileSync(join(repository, 'pnpm-lock.yaml'), 'utf8');
    const parsed: { packages: Record<string, { cpu?: string[]; os?: string[]; libc?: string[] }> } = parse(raw);
    const lock = registryLock(raw);
    expect(Object.keys(lock.packages)).toEqual(Object.keys(parsed.packages));
    for (const [key, entry] of Object.entries(parsed.packages)) {
        for (const field of ['cpu', 'os', 'libc'] as const) expect(lock.packages[key]?.[field]).toEqual(entry[field]);
    }
    expect(JSON.stringify(lock)).not.toMatch(/link:|git\+|https?:|file:/);
    expect(() => registryLock(raw.replace('resolution: {integrity:', 'resolution: {tarball:'))).toThrow();
});

test('pnpm получает подготовленный список и затем устанавливает зависимости без сети', async () => {
    using work = createTemporary('tests');
    const body = JSON.stringify({ name: '@example/module', version: '1.0.0' });
    const bytes = Buffer.alloc(2048);
    new Header({ path: 'package/package.json', mode: 0o644, size: body.length, type: 'File' }).encode(bytes);
    bytes.write(body, 512);
    const tarball = gzipSync(bytes);
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    const lock = registryLock(
        `\npackages:\n\n  '@example/module@1.0.0':\n    resolution: {integrity: ${integrity}}\n\n  foreign@1.0.0:\n    resolution: {integrity: ${integrity}}\n    os: [haiku]\n\nsnapshots:\n`
    );
    const cache = join(work.path, 'cache');
    const checkout = join(work.path, 'project');
    const store = join(work.path, 'store');
    let registry = '';
    const server = createServer((request, response) => {
        if (request.url?.endsWith('.tgz')) return response.end(tarball);
        if (request.url?.startsWith('/-/')) return response.writeHead(404).end('{}');
        const name = request.url === '/foreign' ? 'foreign' : '@example/module';
        const version = {
            name,
            version: '1.0.0',
            dist: { integrity, tarball: `${registry}/@example/module/-/module-1.0.0.tgz` }
        };
        return response.end(
            JSON.stringify({
                name: version.name,
                versions: { '1.0.0': version },
                time: { '1.0.0': '2024-01-01T00:00:00Z' },
                'dist-tags': { latest: '1.0.0' }
            })
        );
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Нет тестового адреса');
        registry = `http://127.0.0.1:${address.port}`;
        for (const cwd of [cache, checkout]) {
            mkdirSync(cwd);
            writeFileSync(join(cwd, 'pnpm-workspace.yaml'), 'packages: []\nfetchRetries: 0\nfetchTimeout: 2500\n');
            writeFileSync(join(cwd, 'package.json'), '{}');
        }
        writeFileSync(join(cache, 'pnpm-lock.yaml'), JSON.stringify(lock));
        await promisify(execFile)('pnpm', ['fetch', '--ignore-pnpmfile', '--store-dir', store, '--registry', registry], {
            cwd: cache,
            timeout: 8000,
            env: { ...process.env, CI: 'true', pnpm_config_ignore_scripts: 'true', pnpm_config_trust_lockfile: 'false' }
        });
    } finally {
        server.close();
    }
    const manifest = { dependencies: { '@example/module': '1.0.0' }, optionalDependencies: { foreign: '1.0.0' } };
    writeFileSync(join(checkout, 'package.json'), JSON.stringify(manifest));
    const version = { specifier: '1.0.0', version: '1.0.0' };
    const importers = { '.': { dependencies: { '@example/module': version }, optionalDependencies: { foreign: version } } };
    writeFileSync(join(checkout, 'pnpm-lock.yaml'), JSON.stringify({ ...lock, importers }));
    await promisify(execFile)(
        'pnpm',
        ['install', '--offline', '--frozen-lockfile', '--trust-lockfile', '--store-dir', store, '--registry', registry],
        {
            cwd: checkout,
            timeout: 8000,
            env: { ...process.env, CI: 'true' }
        }
    );
    expect(readFileSync(join(checkout, 'node_modules/@example/module/package.json'), 'utf8')).toBe(body);
}, 30000);

test('проверяет политики до отключения сети и сверяет исходный список перед автономной установкой', () => {
    const commands = readFileSync(new URL('./run.sh', import.meta.url), 'utf8');
    expect(commands).toContain('pnpm_config_ignore_scripts=true pnpm_config_trust_lockfile=false pnpm fetch --ignore-pnpmfile');
    expect(commands).toContain('test ! -e "$package/lib" && test ! -L "$package/lib" || exit 1');
    expect(commands.indexOf('test ! -e "$package/lib"')).toBeLessThan(commands.indexOf('cp -R /input/. packages/'));
    expect(commands).toMatch(
        /git checkout.*cmp \.\.\/lock pnpm-lock\.yaml \|\| exit 1\s+pnpm install --offline --frozen-lockfile --trust-lockfile/s
    );
});

test('допускает скрытые модули, но не ссылки, карты и посторонние файлы', async () => {
    using dir = createTemporary('tests');
    const lib = join(dir.path, 'packages/dsh-core/lib');
    mkdirSync(lib, { recursive: true });
    writeFileSync(join(lib, '.hidden.js'), 'export {}');
    await validateBuild(dir.path);
    linkSync(join(lib, '.hidden.js'), join(lib, 'second.js'));
    await expect(validateBuild(dir.path)).rejects.toThrow();
    for (const path of ['index.js.map', '../private.txt', '.Git/config', '.github/hidden', 'node_modules/private/index.js']) {
        using data = createTemporary('tests');
        const output = join(data.path, 'packages/dsh-core/lib');
        mkdirSync(output, { recursive: true });
        mkdirSync(join(output, path, '..'), { recursive: true });
        writeFileSync(join(output, path), '{}');
        await expect(validateBuild(data.path)).rejects.toThrow();
    }
});
