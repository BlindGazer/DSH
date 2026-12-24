import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { create } from 'tar';
import { describe, expect, test, vi } from 'vitest';
import { GitHub } from './github-release.ts';
import { publish as publishRun } from './pr-preview.ts';
import { putPreview, removePreview } from './preview-state.ts';
import { labelDigest } from './release-version.ts';
import { createTemporary } from './temporary.ts';

const sha = '1'.repeat(40);
const message = 'DSH preview PR #42';
const files = new Map([
    ['dsh-core.tgz', Buffer.from('тест')],
    ['dsh-logger.tgz', Buffer.from('лог')]
]);
const version = '1.2.0-pr.42.3.1';
const notes = (name: string) => `## Русский\n\n### Hub\n- RU ${name}\n\n## English\n\n### Hub\n- EN ${name}`;
function fixture(expected = files, get?: (path: string) => unknown) {
    const repo = 'example/repo';
    const state = {
        type: 'tag',
        object: '',
        message,
        head: '',
        closed: false,
        releases: [] as {
            id: number;
            draft: boolean;
            tag_name: string;
            body: string;
            prerelease: boolean;
            name: string;
            assets: { name: string; digest: string; state: string }[];
        }[],
        writes: [] as string[],
        fail: '',
        corrupt: false
    };
    const api = new GitHub(repo, 'fixture', async (url, init) => {
        const { hostname, pathname, searchParams } = new URL(String(url));
        const path = pathname.replace('/repos/example/repo/', '');
        const method = init?.method ?? 'GET';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const release = state.releases[0];
        if (method !== 'GET') state.writes.push(`${method} ${path}`);
        if (state.fail === path) return new Response(null, { status: 503 });
        if (path === 'releases/assets/21') return Response.redirect('https://release-assets.githubusercontent.com/asset', 302);
        if (hostname === 'release-assets.githubusercontent.com') {
            expect(new Headers(init?.headers).has('authorization')).toBe(false);
            return new Response('тест');
        }
        if (method === 'GET' && get) {
            const value = get(path);
            if (value !== undefined) return Response.json(value);
        }
        if (path === 'git/matching-refs/tags/pr-42')
            return Response.json(state.object ? [{ ref: 'refs/tags/pr-42', object: { type: state.type, sha: state.object } }] : []);
        if (path === `git/tags/${state.object}`)
            return Response.json({ tag: 'pr-42', message: state.message, object: { type: 'commit', sha: state.head } });
        if (path === 'git/tags' && method === 'POST') {
            expect(body).toMatchObject({ message, tag: 'pr-42', type: 'commit' });
            state.head = body.object;
            return Response.json({ sha: 'e'.repeat(40) });
        }
        if (path === 'git/refs' || path === 'git/refs/tags/pr-42') {
            if (method === 'DELETE') state.object = '';
            else state.object = body.sha;
            return Response.json({});
        }
        if (path === 'releases' && method === 'GET') return Response.json(state.releases);
        if (path === 'releases' && method === 'POST') {
            expect(body).toMatchObject({ tag_name: 'pr-42', prerelease: true, draft: true, target_commitish: state.head });
            state.releases.push({ ...body, id: 31, assets: [] });
            return Response.json(state.releases[0]);
        }
        if (release && path === 'releases/31') {
            if (method === 'DELETE') {
                state.releases = [];
                return new Response(null, { status: 204 });
            }
            if (method === 'PATCH') Object.assign(release, body);
            return Response.json(release);
        }
        if (release && path === 'releases/31/assets' && method === 'POST') {
            expect(hostname).toBe('uploads.github.com');
            const name = String(searchParams.get('name'));
            const bytes = Buffer.from(await new Response(init?.body).arrayBuffer());
            expect(bytes).toEqual(expected.get(name));
            const asset = {
                name,
                state: 'uploaded',
                digest: state.corrupt ? 'bad' : `sha256:${createHash('sha256').update(bytes).digest('hex')}`
            };
            release.assets.push(asset);
            return Response.json(asset);
        }
        throw new Error(`Неожиданный запрос: ${method} ${url}`);
    });
    const guard = vi.fn(async () => {
        if (state.closed) throw new Error('закрыт');
    });
    const publish = (head = sha) => putPreview(api, 42, head, version, 'Заметки', files, guard);
    const cleanup = () => removePreview(api, 42, async () => state.closed);
    return { api, state, guard, publish, cleanup };
}

describe('Неизменный адрес предварительного выпуска', () => {
    test('при сдвиге базы перечитывает объекты Git, публикует полученный tgz и не использует описание PR', async () => {
        using temp = createTemporary('tests');
        const cwd = temp.path;
        const git = (...args: string[]) =>
            execFileSync(
                'git',
                [
                    '-c',
                    'core.autocrlf=false',
                    '-c',
                    'commit.gpgSign=false',
                    '-c',
                    'user.name=Test',
                    '-c',
                    'user.email=test@example.invalid',
                    ...args
                ],
                { cwd, encoding: 'utf8' }
            ).trim();
        git('init', '--template=', '-q', '-b', 'main');
        git('commit', '-qm', 'base', '--allow-empty');
        const base = git('rev-parse', 'HEAD');
        mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
        writeFileSync(join(cwd, 'docs/changes/a.md'), notes('A'));
        git('add', 'docs');
        const shifted = git('commit-tree', git('write-tree'), '-p', base, '-m', 'shifted');
        writeFileSync(join(cwd, 'docs/changes/b.md'), notes('B'));
        const main = './lib/index.js',
            types = './lib/index.d.ts';
        const pkg = join(cwd, 'packages/dsh-core');
        mkdirSync(join(pkg, 'lib'), { recursive: true });
        writeFileSync(
            join(pkg, 'package.json'),
            JSON.stringify({ name: '@kalex/dsh-core', version, main, types, exports: { '.': { types, default: main } } })
        );
        writeFileSync(join(pkg, main), 'throw new Error("не исполнять")');
        writeFileSync(join(pkg, types), 'export {};');
        git('add', 'docs', 'packages');
        const tree = git('write-tree');
        let head = git('commit-tree', tree, '-p', base, '-m', 'feature');
        const merge = (parent: string) => git('commit-tree', tree, '-p', parent, '-p', head, '-m', 'merge');
        const before = merge(base),
            after = merge(shifted);
        const dir = join(cwd, 'download');
        mkdirSync(dir);
        const file = join(dir, 'dsh-core.tgz');
        await create({ cwd: pkg, file, gzip: true, portable: true, prefix: 'package' }, ['package.json', 'lib/index.js', 'lib/index.d.ts']);
        const repo = { full_name: 'example/repo' };
        const pr = {
            number: 42,
            body: 'MANUAL',
            labels: [{ name: 'release:minor' }],
            state: 'open',
            mergeable: true,
            merge_commit_sha: before,
            head: { ref: 'feature/test', sha: head, repo },
            base: { ref: 'main', sha: base, repo }
        };
        const run = {
            id: 50,
            workflow_id: 7,
            display_title: 'PR #42: pull_request',
            run_number: 3,
            run_attempt: 1,
            head_sha: head,
            head_branch: pr.head.ref,
            event: 'pull_request',
            conclusion: 'success',
            status: 'completed',
            path: '.github/workflows/pr-validation.yml',
            pull_requests: [structuredClone(pr)],
            head_repository: repo,
            repository: repo,
            created_at: '2026-01-01T00:00:00Z'
        };
        const jobs = [
            'Проверка заметок и версий',
            'Анализ исходников',
            'Сборка и тестирование',
            `Упаковка проверенных пакетов [${labelDigest(pr.labels)}]`
        ].map(name => ({ name, run_id: 50, run_attempt: 1, head_sha: head, conclusion: 'success' }));
        let stale = true;
        const { api, state } = fixture(new Map([['dsh-core.tgz', readFileSync(file)]]), path => {
            if (path === 'actions/workflows/pr-validation.yml') return { id: 7 };
            if (path === 'actions/runs/50/attempts/1/jobs') return { total_count: jobs.length, jobs };
            if (path === 'actions/runs/50') return run;
            if (path === 'pulls/42') return pr;
            if (path === 'actions/workflows/pr-validation.yml/runs') return { total_count: 1, workflow_runs: [run] };
            if (path === 'releases/latest') return { tag_name: '1.1.2', prerelease: false, draft: false };
            if (path === 'git/ref/tags/1.1.2') return { ref: 'refs/tags/1.1.2' };
            if (path === 'git/ref/heads/main')
                return { ref: 'refs/heads/main', object: { type: 'commit', sha: stale ? shifted : pr.base.sha } };
            if (path === 'git/ref/heads/feature/test') return { ref: 'refs/heads/feature/test', object: { type: 'commit', sha: head } };
            return undefined;
        });
        let fetches = 0;
        const publish = () =>
            publishRun(
                api,
                run,
                dir,
                () => {
                    fetches++;
                    const result = pr.merge_commit_sha;
                    pr.base.sha = shifted;
                    pr.merge_commit_sha = after;
                    return result;
                },
                cwd
            );
        await expect(publish()).rejects.toThrow(/состав/);
        expect(fetches).toBe(0);
        expect(state.writes).toEqual([]);
        stale = false;
        await publish();
        expect(fetches).toBe(2);
        expect(state.releases[0]?.body).toBe(`<!-- ${message} -->\n\n${notes('B')}`);
        expect(state.head).toBe(head);
        expect(git('rev-parse', 'HEAD')).toBe(base);
        state.writes = [];
        pr.labels = [];
        await expect(publish()).rejects.toThrow(/метки/);
        pr.labels = [{ name: 'release:minor' }];
        pr.state = 'closed';
        await expect(publish()).rejects.toThrow();
        pr.state = 'open';
        writeFileSync(file, 'bad');
        await expect(publish()).rejects.toThrow();
        mkdirSync(join(cwd, '.github/workflows'), { recursive: true });
        writeFileSync(join(cwd, '.github/workflows/new.yml'), 'name: change');
        git('add', '.github');
        const changed = git('write-tree');
        head = git('commit-tree', changed, '-p', head, '-m', 'workflow');
        pr.head.sha = run.head_sha = head;
        run.pull_requests = [structuredClone(pr)];
        for (const job of jobs) job.head_sha = head;
        pr.merge_commit_sha = git('commit-tree', changed, '-p', shifted, '-p', head, '-m', 'merge');
        await expect(publish()).rejects.toThrow(/Workflows: write/);
        expect(state.writes).toEqual([]);
    }, 15000);

    test.each(['замена', 'очистка', 'только тег'])('смена состояния во время последней проверки владельца: %s', async mode => {
        let reads = -100;
        const { state, publish, cleanup } = fixture(files, path => {
            if (path.startsWith('git/tags/') && ++reads === 2) state.closed = !state.closed;
            return undefined;
        });
        await publish();
        reads = 0;
        state.writes = [];
        if (mode === 'замена') await expect(publish('3'.repeat(40))).rejects.toThrow(/закрыт/);
        else {
            state.closed = true;
            if (mode === 'только тег') state.releases = [];
            await cleanup();
        }
        expect(state.writes).toEqual([]);
    });

    test('без дайджеста сверяет фактические байты по ID, не пересылает токен хранилищу', async () => {
        const { state, publish } = fixture();
        await publish();
        const asset = state.releases[0]?.assets[0];
        if (!asset) throw new Error();
        Object.assign(asset, { id: 21, digest: null });
        state.writes = [];
        await publish();
        expect(state.writes).toEqual([]);
    });
    test('обновляет только свой тег, повтор не пишет, после закрытия повторная очистка безопасна', async () => {
        const { state, publish, cleanup } = fixture();
        await publish();
        const first = structuredClone(state.releases[0]);
        expect(first).toMatchObject({ draft: false, prerelease: true, tag_name: 'pr-42', body: `<!-- ${message} -->\n\nЗаметки` });
        state.writes = [];
        await publish();
        expect(state.writes).toEqual([]);
        await publish('2'.repeat(40));
        expect(state.releases).toHaveLength(1);
        expect(state.releases[0]?.assets).toEqual(first?.assets);
        expect(state.head).toBe('2'.repeat(40));
        state.writes = [];
        await cleanup();
        expect(state.writes).toEqual([]);
        state.closed = true;
        await cleanup();
        await cleanup();
        expect(state.writes).toEqual(['DELETE releases/31', 'DELETE git/refs/tags/pr-42']);
        await expect(publish()).rejects.toThrow(/закрыт/);
        expect(state.releases).toEqual([]);
    });
    test.each(['чужой владелец', 'ручной тег', 'стабильный выпуск', 'чужой черновик', 'два выпуска'])(
        'не изменяет занятый адрес: %s',
        async condition => {
            const { state, publish, cleanup } = fixture();
            await publish();
            state.writes = [];
            const r = state.releases[0];
            if (!r) throw new Error();
            if (condition === 'чужой владелец') state.message = 'DSH preview PR #420';
            if (condition === 'ручной тег') state.type = 'commit';
            if (condition === 'стабильный выпуск') r.prerelease = false;
            if (condition === 'чужой черновик') {
                r.draft = true;
                r.body = 'manual';
            }
            if (condition === 'два выпуска') state.releases.push({ ...r, id: 99 });
            await expect(publish()).rejects.toThrow();
            state.closed = true;
            await expect(cleanup()).rejects.toThrow();
            expect(state.writes).toEqual([]);
        }
    );
    test('не открывает выпуск при ошибке загрузки или подмене байтов', async () => {
        for (const corrupt of [false, true]) {
            const { state, publish } = fixture();
            state.corrupt = corrupt;
            if (!corrupt) state.fail = 'releases/31/assets';
            await expect(publish()).rejects.toThrow();
            expect(state.releases[0]?.draft).toBe(true);
            state.fail = '';
            state.corrupt = false;
            await publish();
            expect(state.releases[0]?.draft).toBe(false);
        }
    });
    test('останавливается перед открытием при закрытии во время загрузки', async () => {
        const { state, publish, guard, cleanup } = fixture();
        guard.mockImplementation(async () => {
            if (state.releases[0]?.assets.length) {
                state.closed = true;
                throw new Error('закрыт');
            }
        });
        await expect(publish()).rejects.toThrow(/закрыт/);
        expect(state.releases[0]?.draft).toBe(true);
        await cleanup();
        expect(state.releases).toEqual([]);
    });
});
