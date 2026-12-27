import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { create } from 'tar';
import { describe, expect, test } from 'vitest';
import { publish as publishRun } from './pr-preview.ts';
import { fixture } from './preview-fixture.ts';
import { labelDigest } from './release-version.ts';
import { createTemporary } from './temporary.ts';

const message = 'DSH preview PR #42';
const version = '1.2.0-test';
const notes = (name: string) => `## Русский\n\n### Hub\n- RU ${name}\n\n## English\n\n### Hub\n- EN ${name}`;

describe('Неизменный адрес предварительного выпуска', () => {
    test('при сдвиге базы требует новой сборки, публикует полученный tgz и не использует описание PR', async () => {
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
        const snapshot = { name: `Сверить базу [${labelDigest(pr.labels)}] [${base}]`, conclusion: 'success' };
        const jobs = ['Проверка изменений', 'Статические проверки', 'Сборка', 'Тесты', 'Проверка пакетов', 'Упаковка'].map(name => ({
            name,
            steps: name === 'Упаковка' ? [snapshot] : [],
            run_id: 50,
            run_attempt: 1,
            head_sha: head,
            conclusion: 'success'
        }));
        let stale = true;
        const { api, state } = fixture(path => {
            if (path === 'actions/workflows/pr-validation.yml') return { id: 7 };
            if (path === 'actions/runs/50/attempts/1/jobs') return { total_count: jobs.length, jobs };
            if (path === 'actions/runs/50') return run;
            if (path === 'pulls/42') return pr;
            if (path === 'actions/workflows/pr-validation.yml/runs') return { total_count: 1, workflow_runs: [run] };
            if (path === 'releases/latest') return { tag_name: '1.1.2', prerelease: false, draft: false };
            if (path === 'git/ref/tags/1.1.2') return { ref: 'refs/tags/1.1.2', object: { type: 'commit', sha: base } };
            if (path === 'git/ref/heads/main')
                return { ref: 'refs/heads/main', object: { type: 'commit', sha: stale ? shifted : pr.base.sha } };
            if (path === 'git/ref/heads/feature/test') return { ref: 'refs/heads/feature/test', object: { type: 'commit', sha: head } };
            return undefined;
        });
        const select = () =>
            publishRun(
                api,
                run,
                undefined,
                () => {
                    throw new Error('Преждевременное получение слияния');
                },
                cwd
            );
        const real = structuredClone(pr);
        pr.head.sha = run.head_sha = shifted;
        await expect(select()).resolves.toBe(false);
        pr.head.sha = run.head_sha = real.head.sha;
        pr.labels = [{ name: 'release:skip' }];
        await expect(select()).resolves.toBe(false);
        expect(state.requests.some(path => path.includes('/jobs'))).toBe(false);
        pr.labels = real.labels;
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
        await expect(publish()).rejects.toThrow(/main/);
        expect(fetches).toBe(0);
        expect(state.writes).toEqual([]);
        stale = false;
        await expect(publish()).rejects.toThrow(/попытка/);
        expect(state.writes).toEqual([]);
        run.pull_requests = [structuredClone(pr)];
        snapshot.name = snapshot.name.replace(base, shifted);
        await expect(select()).rejects.toThrow(/main/);
        git('update-ref', 'refs/heads/main', shifted);
        await expect(select()).resolves.toBe(true);
        await publish();
        expect(fetches).toBe(2);
        expect(state.releases[0]?.body).toBe(`<!-- ${message} -->\n\n${notes('B')}`);
        expect(state.target('test')).toBe(head);
        expect([...state.files.values()]).toEqual([readFileSync(file)]);
        expect(git('rev-parse', 'HEAD')).toBe(shifted);
        state.writes = [];
        pr.labels = [{ name: 'release:skip' }];
        await expect(publish()).resolves.toBe(false);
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
        await expect(publish()).rejects.toThrow(/отдельного PR/);
        expect(state.writes).toEqual([]);
    }, 15000);
});
