import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { create } from 'tar';
import { describe, expect, test, vi } from 'vitest';
import { cleanup, metadata, planPreview } from './pr-context.ts';
import { publish } from './pr-preview.ts';
import { fixture } from './preview-fixture.ts';
import { createTemporary } from './temporary.ts';

const notes = (name: string) => `## Русский\n\n### Hub\n- RU ${name}\n\n## English\n\n### Hub\n- EN ${name}`;

async function setup(cwd: string, ref = 'feature/test', external = false) {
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
    git('remote', 'add', 'origin', '.');
    mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
    writeFileSync(join(cwd, 'docs/changes/a.md'), notes('A'));
    git('add', 'docs');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(join(cwd, 'docs/changes/b.md'), notes('B'));
    const version = '1.2.0';
    const main = './lib/index.js';
    const types = './lib/index.d.ts';
    const manifest = { name: '@kalex/dsh-core', version, main, types, exports: { '.': { types, default: main } } };
    const pkg = join(cwd, 'packages/dsh-core');
    mkdirSync(join(pkg, 'lib'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify(manifest));
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }));
    writeFileSync(join(pkg, main), 'throw new Error("не исполнять")');
    writeFileSync(join(pkg, types), 'export {};');
    git('add', 'docs', 'packages', 'package.json');
    const tree = git('write-tree');
    const head = git('commit-tree', tree, '-p', base, '-m', 'feature');
    const merge = git('commit-tree', tree, '-p', base, '-p', head, '-m', 'merge');
    git('update-ref', 'refs/pull/42/head', head);
    git('update-ref', 'refs/pull/42/merge', merge);
    const dir = join(cwd, 'archives');
    mkdirSync(dir);
    const file = join(dir, 'dsh-core.tgz');
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ ...manifest, version: `${version}-test` }));
    await create({ cwd: pkg, file, gzip: true, portable: true, prefix: 'package' }, ['package.json', 'lib/index.js', 'lib/index.d.ts']);
    const repo = { full_name: 'example/repo' };
    const source = external ? { full_name: 'fork/project' } : repo;
    const pr = {
        number: 42,
        body: 'MANUAL',
        labels: [{ name: 'release:major' }],
        state: 'open',
        mergeable: true,
        merge_commit_sha: merge,
        head: { ref, sha: head, repo: source },
        base: { ref: 'main', sha: base, repo }
    };
    const run = {
        id: 50,
        workflow_id: 7,
        run_number: 3,
        run_attempt: 1,
        head_sha: head,
        head_branch: ref,
        event: 'pull_request_target',
        conclusion: null,
        status: 'in_progress',
        path: '.github/workflows/pr-validation.yml',
        pull_requests: [structuredClone(pr)],
        head_repository: source,
        repository: repo,
        created_at: '2026-01-01T00:00:00Z'
    };
    const live = { main: base, tag: '1.1.2', changeOnGuard: false };
    const { api, state } = fixture(path => {
        if (path === 'actions/workflows/pr-validation.yml') return { id: 7 };
        if (path === 'actions/runs/50') return run;
        if (path === 'pulls/42') return pr;
        if (path === 'actions/workflows/pr-validation.yml/runs') return { total_count: 1, workflow_runs: [run] };
        if (path === 'releases/latest') return { tag_name: live.tag, prerelease: false, draft: false };
        const tag = { ref: `refs/tags/${live.tag}`, object: { type: 'commit', sha: base } };
        if (path === `git/ref/tags/${live.tag}`) return tag;
        if (path === `git/matching-refs/tags/${live.tag}`) return [tag];
        if (path === 'tags') return [{ name: live.tag, commit: { sha: base } }];
        if (path === 'git/ref/heads/main') return { ref: 'refs/heads/main', object: { type: 'commit', sha: live.main } };
        if (path === `git/ref/heads/${ref}`) return { ref: `refs/heads/${ref}`, object: { type: 'commit', sha: head } };
        if (path === 'git/matching-refs/tags/test' && live.changeOnGuard) pr.labels = [{ name: 'release:skip' }];
        return undefined;
    });
    state.releases.push({
        id: 100,
        name: live.tag,
        tag_name: live.tag,
        target_commitish: 'main',
        prerelease: false,
        draft: false,
        assets: [],
        body: 'historical'
    });
    const expected = { id: 50, attempt: 1, number: 42, tools: base, source: source.full_name, head, ref };
    const env = {
        RUNNER_TEMP: cwd,
        HEAD_SHA: head,
        TOOLS: base,
        ATTEMPT: '1',
        PROJECT: 'true',
        SKIP: 'false',
        INTERNAL: String(!external),
        PUBLISH: 'true',
        VERSION: `${version}-test`,
        STABLE: live.tag,
        GITHUB_OUTPUT: join(cwd, 'output')
    };
    const ctx = { api, cwd, expected, env };
    return { git, state, live, ctx, env, pr, run, file, base, head };
}

describe('Одна проверенная попытка и постоянный адрес', () => {
    test('предварительная версия из исходников, описание из текущих заметок, запись только при актуальном разрешении', async () => {
        using tmp = createTemporary('tests');
        const { ctx, env, pr, state, file, base, head, git, live } = await setup(tmp.path);
        live.main = head;
        await expect(publish(ctx)).rejects.toThrow(/main/);
        live.main = base;
        env.VERSION = '2.0.0-test';
        await expect(publish(ctx)).rejects.toThrow(/версия/);
        env.VERSION = '1.2.0-test';
        live.changeOnGuard = true;
        await expect(publish(ctx)).rejects.toThrow(/release:skip/);
        expect(state.writes).toEqual([]);
        live.changeOnGuard = false;
        pr.labels = [];
        await publish(ctx);
        const release = state.releases.find(item => item.tag_name === 'test');
        expect(release?.body).toBe(`<!-- DSH preview PR #42 -->\n\n${notes('B')}`);
        expect(release?.name).toBe('1.2.0-test');
        expect(state.target('test')).toBe(head);
        expect([...state.files.values()]).toEqual([readFileSync(file)]);
        expect(git('rev-parse', 'HEAD')).toBe(base);
        state.writes = [];
        pr.labels = [{ name: 'release:skip' }];
        await expect(publish(ctx)).rejects.toThrow(/release:skip/);
        pr.labels = [];
        pr.state = 'closed';
        await expect(publish(ctx)).rejects.toThrow(/закрыт/);
        pr.state = 'open';
        writeFileSync(file, 'bad');
        await expect(publish(ctx)).rejects.toThrow();
        mkdirSync(join(tmp.path, '.github/workflows'), { recursive: true });
        writeFileSync(join(tmp.path, '.github/workflows/new.yml'), 'name: change');
        git('add', '.github');
        const changed = git('commit-tree', git('write-tree'), '-p', head, '-m', 'workflow');
        git('update-ref', 'refs/pull/42/head', changed);
        await expect(publish(ctx)).rejects.toThrow(/ветка/);
        ctx.expected.head = changed;
        await expect(publish(ctx)).rejects.toThrow(/отдельного/);
        expect(state.writes).toEqual([]);
    }, 30000);

    test('равенство предупреждает, не меняя номер и не отключая предварительную публикацию', async () => {
        using tmp = createTemporary('tests');
        const { ctx, live, state } = await setup(tmp.path);
        live.tag = '1.2.0';
        const previous = state.releases[0];
        if (!previous) throw new Error('Нет стабильной границы');
        previous.tag_name = live.tag;
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        try {
            const plan = await planPreview(ctx);
            expect(plan.version).toBe('1.2.0-test');
            expect(log).toHaveBeenCalledWith(expect.stringContaining('Версия не изменилась'));
            expect(log).toHaveBeenCalledWith(expect.stringContaining('::warning::Версия 1.2.0 не изменилась'));
        } finally {
            log.mockRestore();
        }
        expect(state.writes).toEqual([]);
    }, 15000);

    test.each([
        ['feature/test', true, false],
        ['Feature/test', false, false],
        ['pipeline/test', false, false],
        ['bugfix/test', false, true],
        ['feature/test', false, false]
    ] as const)(
        'полный путь %s, сторонняя копия %s, пропуск %s',
        async (ref, external, skip) => {
            using tmp = createTemporary('tests');
            const { ctx, env, pr, state } = await setup(tmp.path, ref, external);
            if (skip) pr.labels = [{ name: 'release:skip' }];
            await metadata(ctx);
            const data = Object.fromEntries(
                readFileSync(env.GITHUB_OUTPUT, 'utf8')
                    .trim()
                    .split('\n')
                    .map(row => row.split('='))
            );
            expect(data).toMatchObject({
                current: 'true',
                project: 'true',
                internal: String(!external),
                skip: String(skip),
                publish: String(!external && !skip && ref === 'feature/test')
            });
            if (external) await expect(cleanup(ctx)).rejects.toThrow(/Сторонняя/);
            if (data.publish === 'false') await expect(planPreview(ctx)).rejects.toThrow();
            expect(state.writes).toEqual([]);
        },
        15000
    );
});
