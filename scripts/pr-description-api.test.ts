import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, context, metadata } from './pr-context.ts';
import { describePull, type Pull } from './pr-description.ts';
import { report } from './release-summary.ts';
import { createTemporary } from './temporary.ts';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(async () => {}) }));
vi.mock('./release-summary.ts', () => ({ report: vi.fn() }));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(report).mockClear();
});

const notes = '## Русский\n\n### Hub\n- `$(exit 1)`\n\n## English\n\n### Hub\n- `echo $HOME`';
const skip = [{ name: 'release:skip' }];

function fixture(root: string, scenario = '') {
    const cwd = join(root, 'origin');
    const trusted = join(root, 'trusted');
    mkdirSync(cwd);
    const git = (...args: string[]) =>
        execFileSync(
            'git',
            [
                '-c',
                'core.autocrlf=false',
                '-c',
                'user.name=Test',
                '-c',
                'user.email=test@example.invalid',
                '-c',
                'commit.gpgSign=false',
                ...args
            ],
            { cwd, encoding: 'utf8' }
        ).trim();
    git('init', '-q', '--template=', '-b', 'main');
    git('commit', '--allow-empty', '-qm', 'base');
    const oldBase = git('rev-parse', 'HEAD');
    mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
    const overflow = scenario === 'переполнение';
    if (overflow) {
        writeFileSync(join(cwd, 'docs/changes/prior.md'), notes.replace('`echo $HOME`', 'x'.repeat(40000)));
        git('add', '--', 'docs');
    }
    git('commit', '--allow-empty', '-qm', 'main');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(join(cwd, 'docs/changes/a.md'), overflow ? notes.replace('`echo $HOME`', 'y'.repeat(30000)) : notes);
    git('add', '--', 'docs');
    const tree = git('write-tree');
    const head = git('commit-tree', tree, '-p', overflow ? base : oldBase, '-m', 'feature');
    const old = git('commit-tree', tree, '-p', oldBase, '-p', head, '-m', 'old');
    const merge = git('commit-tree', tree, '-p', base, '-p', head, '-m', 'merge');
    const ref = 'refs/pull/12/merge';
    git('update-ref', 'refs/pull/12/head', head);
    if (!['задержка ссылки', 'нет слияния'].includes(scenario)) git('update-ref', ref, scenario === 'старые родители' ? old : merge);
    git('clone', '--template=', '-q', pathToFileURL(cwd).href, trusted);
    const repo = { full_name: 'example/repo', default_branch: 'main' };
    const pr: Pull = {
        number: 12,
        state: 'open',
        body: 'old',
        base: { ref: 'main', sha: base, repo },
        head: { sha: head, repo, ref: 'feature/a#test' },
        labels: [],
        mergeable: true,
        merge_commit_sha: merge
    };
    const env = {
        GITHUB_EVENT_NAME: 'pull_request_target',
        GITHUB_EVENT_PATH: join(root, 'event.json'),
        GITHUB_OUTPUT: join(root, 'output'),
        GITHUB_REPOSITORY: repo.full_name,
        GH_TOKEN: 'fixture',
        GITHUB_RUN_ID: '700',
        GITHUB_RUN_ATTEMPT: '2',
        GITHUB_SHA: base,
        HEAD_SHA: head,
        TOOLS: base,
        SKIP: 'false',
        ATTEMPT: '2',
        PROJECT: 'false',
        INTERNAL: 'true',
        PUBLISH: 'false'
    };
    const event = { action: 'opened', repository: repo, number: 12, pull_request: structuredClone(pr) };
    writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify(event));
    const run = {
        id: 700,
        event: 'pull_request_target',
        run_number: 58,
        run_attempt: 2,
        status: scenario === 'очередь' || scenario === 'задание завершилось' ? 'pending' : 'in_progress',
        conclusion: null,
        created_at: '2026-01-01T00:00:00Z',
        path: '.github/workflows/pr-validation.yml',
        workflow_id: 22,
        repository: repo,
        head_repository: repo,
        head_branch: pr.head.ref,
        head_sha: head,
        pull_requests: [event.pull_request]
    };
    const writes: string[] = [];
    let reads = 0;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        const { pathname, searchParams } = new URL(url);
        expect(init.redirect).toBe('error');
        if (pathname.endsWith('/git/ref/heads/feature/a%23test'))
            return Response.json({
                ref: 'refs/heads/feature/a#test',
                object: { type: 'commit', sha: scenario === 'сдвиг head' && reads >= 1 ? oldBase : head }
            });
        if (pathname.endsWith('/git/ref/heads/main')) {
            const advanced = scenario === 'устаревшая база' || (scenario === 'сдвиг main' && reads >= 1);
            return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: advanced ? head : base } });
        }
        if (pathname.endsWith('/pulls/12')) {
            if (init.method === 'PATCH') {
                const patch = JSON.parse(String(init.body));
                expect(Object.keys(patch)).toEqual(['body']);
                writes.push(patch.body);
                pr.body = patch.body;
            } else if (++reads === 1) {
                if (scenario === 'конфликт') return Response.json({ ...pr, mergeable: false });
                if (scenario === 'пересчёт') return Response.json({ ...pr, mergeable: null, merge_commit_sha: old });
                if (scenario === 'старые родители') return Response.json({ ...pr, merge_commit_sha: old });
                if (scenario === 'несовпадение SHA') return Response.json({ ...pr, merge_commit_sha: base });
            } else if (reads === 2) {
                if (scenario !== 'нет слияния') git('update-ref', ref, merge);
                if (scenario === 'метка') pr.labels = skip;
                if (scenario === 'закрытие') pr.state = 'closed';
                if (scenario === 'нет ответа') return new Response(null, { status: 503 });
                if (scenario === 'смена слияния') pr.merge_commit_sha = old;
                if (scenario === 'другая метка') pr.labels = [{ name: 'feature' }];
                pr.body = 'edited';
            }
            return Response.json(pr);
        }
        expect(init.method).toBe('GET');
        if (pathname.endsWith('/actions/workflows/pr-validation.yml')) return Response.json({ id: 22 });
        if (pathname.endsWith('/actions/runs/700')) return Response.json(run);
        if (pathname.endsWith('/actions/runs/700/attempts/2/jobs')) {
            expect(searchParams.get('per_page')).toBe('100');
            const finished = scenario === 'задание завершилось' && reads > 0;
            return Response.json({
                total_count: 1,
                jobs: [
                    {
                        name: 'Обновление описания',
                        run_id: run.id,
                        run_attempt: run.run_attempt,
                        head_sha: run.head_sha,
                        status: finished ? 'completed' : 'in_progress',
                        conclusion: finished ? 'cancelled' : null
                    }
                ]
            });
        }
        const stable = { id: 1, tag_name: '1.1.2', prerelease: false, draft: false };
        const tag = { ref: 'refs/tags/1.1.2', object: { type: 'commit', sha: oldBase } };
        if (pathname.endsWith('/releases/latest')) return Response.json(stable);
        if (pathname.endsWith('/git/ref/tags/1.1.2')) return Response.json(tag);
        if (pathname.endsWith('/git/matching-refs/tags/1.1.2')) return Response.json([tag]);
        if (pathname.endsWith('/tags')) return Response.json([{ name: '1.1.2', commit: { sha: oldBase } }]);
        if (pathname.endsWith('/releases')) return Response.json([stable]);
        expect(pathname).toBe('/repos/example/repo/actions/workflows/pr-validation.yml/runs');
        if (searchParams.has('status')) return Response.json({ total_count: 0, workflow_runs: [] });
        return Response.json({ total_count: 1, workflow_runs: [run] });
    });
    return { git, trusted, writes, env, event, pr, base, run };
}

describe('Актуальность доверенного описания и отбора', () => {
    test.each(['пересчёт', 'задержка ссылки', 'старые родители', 'несовпадение SHA', 'другая метка', 'очередь'])(
        '%s: получает объекты без checkout и записывает один раз только body',
        async scenario => {
            using tmp = createTemporary('tests');
            const { env, trusted, writes, git, base } = fixture(tmp.path, scenario);
            await describePull(env, trusted);
            await describePull(env, trusted);
            expect(writes).toEqual([`edited\n\n<!-- dsh-notes:start -->\n${notes}\n<!-- dsh-notes:end -->`]);
            expect(vi.mocked(report).mock.calls.flat().join('\n')).not.toMatch(/edited|feature\/a#test|exit 1|echo \$HOME/);
            expect(git('-C', trusted, 'rev-parse', 'HEAD')).toBe(base);
            expect(git('-C', trusted, 'status', '--porcelain')).toBe('');
        },
        15000
    );

    test.each([
        'конфликт',
        'устаревшая база',
        'сдвиг main',
        'сдвиг head',
        'метка',
        'закрытие',
        'нет ответа',
        'смена слияния',
        'нет слияния',
        'задание завершилось'
    ])(
        '%s: не пишет из устаревшего состояния',
        async scenario => {
            using tmp = createTemporary('tests');
            const { env, trusted, writes } = fixture(tmp.path, scenario);
            await expect(describePull(env, trusted)).rejects.toThrow();
            expect(writes).toEqual([]);
        },
        15000
    );

    test('повтор читает актуальную метку и передаёт состав без тяжёлых заданий; старый снимок не даёт права на запись', async () => {
        using tmp = createTemporary('tests');
        const { env, trusted, pr, writes } = fixture(tmp.path);
        pr.labels = skip;
        const ctx = context(env, trusted);
        await metadata(ctx);
        const data = Object.fromEntries(
            readFileSync(env.GITHUB_OUTPUT, 'utf8')
                .trim()
                .split('\n')
                .map(row => row.split('='))
        );
        expect(data).toEqual({
            current: 'true',
            skip: 'true',
            internal: 'true',
            publish: 'false',
            attempt: '2',
            project: 'false',
            head: pr.head.sha,
            tools: pr.base.sha
        });
        await expect(describePull(env, trusted)).rejects.toThrow(/release:skip/);
        await expect(cleanup(ctx)).rejects.toThrow(/release:skip/);
        env.SKIP = 'true';
        await cleanup(ctx);
        expect(writes).toEqual([]);
    }, 15000);

    test.each([false, true])(
        'лёгкий путь отклоняет переполнение будущего выпуска до слияния, пропуск: %s',
        async skipped => {
            using tmp = createTemporary('tests');
            const { env, trusted, pr, writes } = fixture(tmp.path, 'переполнение');
            if (skipped) pr.labels = skip;
            await expect(metadata(context(env, trusted))).rejects.toThrow(/65536/);
            expect(writes).toEqual([]);
        },
        15000
    );

    test('не допускает устаревшую попытку к тяжёлым заданиям', async () => {
        using tmp = createTemporary('tests');
        const { env, trusted, run, writes } = fixture(tmp.path);
        run.run_attempt++;
        await metadata(context(env, trusted));
        expect(readFileSync(env.GITHUB_OUTPUT, 'utf8')).toBe('current=false\n');
        expect(writes).toEqual([]);
    });

    test('нет права на запись с данными другого события или попытки', async () => {
        using tmp = createTemporary('tests');
        const { env, event, trusted, writes } = fixture(tmp.path);
        for (const patch of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_RUN_ID: '-1' }, { GITHUB_SHA: event.pull_request.head.sha }])
            expect(() => context({ ...env, ...patch }, trusted)).toThrow();
        for (const patch of [{ ATTEMPT: '1' }, { HEAD_SHA: env.TOOLS }, { INTERNAL: 'false' }, { PROJECT: 'true' }, { PUBLISH: 'true' }])
            await expect(describePull({ ...env, ...patch }, trusted)).rejects.toThrow(/попытка/);
        for (const action of ['closed', 'labeled', 'edited', 'unlabeled']) {
            writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify({ ...event, action }));
            expect(() => context(env, trusted)).toThrow();
        }
        expect(writes).toEqual([]);
    }, 15000);
});
