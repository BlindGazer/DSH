import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { currentDescriptionRun, type DescriptionRun, describePull, type Pull, type RunList } from './pr-description.ts';
import { report } from './release-summary.ts';
import { createTemporary } from './temporary.ts';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(async () => {}) }));
vi.mock('./release-summary.ts', () => ({ report: vi.fn() }));

const run: DescriptionRun = {
    id: 700,
    event: 'pull_request_target',
    display_title: 'PR #12: pull_request_target',
    run_number: 58,
    run_attempt: 2,
    status: 'in_progress',
    created_at: '2026-01-01T00:00:00Z',
    path: '.github/workflows/pr-validation.yml'
};

function check(current: DescriptionRun, pages: RunList[] = []) {
    const list = vi.fn(async (_created: string, page: number) => {
        const data = pages[page - 1];
        if (!data) throw new Error('нет страницы');
        return data;
    });
    return currentDescriptionRun(12, 700, 2, current, list);
}

describe('Актуальность доверенной попытки обновления PR', () => {
    test.each([
        { id: 701 },
        { run_attempt: 3 },
        { event: 'pull_request' },
        { display_title: 'PR #120: pull_request_target' },
        { status: 'completed' },
        { path: '.github/workflows/other.yml' }
    ])('останавливает несоответствие %j', async changes => {
        await expect(check({ ...run, ...changes })).resolves.toBe(false);
    });

    test('не принимает новую попытку другого PR за более свежие заметки', async () => {
        const other = { ...run, id: 701, run_number: 59, display_title: 'PR #120: pull_request_target' };
        await expect(check(run, [{ total_count: 2, workflow_runs: [other, run] }])).resolves.toBe(true);
    });

    test('не полагается на порядок выдачи, замечает новый запуск даже на другой странице', async () => {
        const other = { ...run, id: 701, run_number: 59, display_title: 'PR #120: pull_request_target' };
        const first = { total_count: 101, workflow_runs: [run, ...Array.from({ length: 99 }, (_, i) => ({ ...other, id: 701 + i }))] };
        const next = { total_count: 101, workflow_runs: [{ ...run, id: 800, run_number: 60 }] };
        await expect(check(run, [first, next])).resolves.toBe(false);
    });

    test('отличает непроверенную выборку от подтверждённого вытеснения запуска', async () => {
        for (const page of [
            { total_count: 1001, workflow_runs: [run] },
            { total_count: 1, workflow_runs: [] },
            { total_count: 1, workflow_runs: [{ ...run, id: 699, run_number: 57 }] }
        ]) {
            await expect(check(run, [page])).rejects.toThrow(/подтвердить/);
        }
        await expect(check(run, [{ total_count: 1, workflow_runs: [{ ...run, run_attempt: 3 }] }])).resolves.toBe(false);
    });

    test.each([
        'пересчёт',
        'задержка ссылки',
        'старые родители',
        'несовпадение SHA',
        'конфликт',
        'устаревшая база PR',
        'main ушла после расчёта',
        'база догнала main',
        'сдвиг head после расчёта'
    ])('%s: без смены checkout, по свежему GET передаёт только body, повтор не пишет', async scenario => {
        vi.mocked(report).mockClear();
        using tmp = createTemporary('tests');
        const cwd = join(tmp.path, 'origin');
        const trusted = join(tmp.path, 'trusted');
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
        const base = git('rev-parse', 'HEAD');
        const notes = '## Русский\n\n### Hub\n- `$(exit 1)`\n\n## English\n\n### Hub\n- `echo $HOME`';
        mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
        writeFileSync(join(cwd, 'docs/changes/a.md'), notes);
        writeFileSync(join(cwd, 'package.json'), 'not a manifest');
        git('add', '--', 'docs', 'package.json');
        const tree = git('write-tree');
        const head = git('commit-tree', tree, '-p', base, '-m', 'feature');
        // Доверенный checkout ещё на B1, а REST уже видит B2. Старый merge не приносит объект B2.
        const old = git('commit-tree', tree, '-p', base, '-p', head, '-m', 'old');
        const shifted = git('commit-tree', git('rev-parse', `${base}^{tree}`), '-p', base, '-m', 'shifted');
        const merge = git('commit-tree', tree, '-p', shifted, '-p', head, '-m', 'merge');
        const ref = 'refs/pull/12/merge';
        if (scenario !== 'задержка ссылки') git('update-ref', ref, ['старые родители', 'пересчёт'].includes(scenario) ? old : merge);
        git('clone', '--template=', '-q', '--depth=1', pathToFileURL(cwd).href, trusted);
        const repo = { full_name: 'example/repo' };
        const pr: Pull = {
            number: 12,
            state: 'open',
            body: 'old',
            base: { ref: 'main', sha: shifted, repo },
            head: { sha: head, repo, ref: 'feature/a#test' },
            labels: [],
            mergeable: true,
            merge_commit_sha: merge
        };
        const env = {
            GITHUB_EVENT_NAME: 'pull_request_target',
            GITHUB_EVENT_PATH: join(tmp.path, 'event.json'),
            GITHUB_REPOSITORY: repo.full_name,
            GH_TOKEN: 'fixture',
            GITHUB_RUN_ID: '700',
            GITHUB_RUN_ATTEMPT: '2'
        };
        writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify({ number: 12, pull_request: pr }));
        const writes: string[] = [];
        let reads = 0;
        vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
            const { pathname, searchParams } = new URL(url);
            expect(init.redirect).toBe('error');
            if (pathname.endsWith('/git/ref/heads/feature/a%23test'))
                return Response.json({
                    ref: 'refs/heads/feature/a#test',
                    object: { type: 'commit', sha: scenario === 'сдвиг head после расчёта' && reads >= 1 ? shifted : head }
                });
            if (pathname.endsWith('/git/ref/heads/main')) {
                const advanced = scenario === 'устаревшая база PR' || (scenario === 'main ушла после расчёта' && reads >= 1);
                return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: advanced ? head : shifted } });
            }
            if (pathname.endsWith('/pulls/12')) {
                if (init.method === 'PATCH') {
                    const patch = JSON.parse(String(init.body));
                    expect(Object.keys(patch)).toEqual(['body']);
                    writes.push(patch.body);
                    pr.body = patch.body;
                } else if (++reads === 1) {
                    if (scenario === 'конфликт') return Response.json({ ...pr, mergeable: false });
                    if (scenario === 'база догнала main')
                        return Response.json({ ...pr, base: { ...pr.base, sha: base }, merge_commit_sha: old });
                    if (scenario === 'пересчёт') return Response.json({ ...pr, mergeable: null, merge_commit_sha: old });
                    if (scenario === 'старые родители') return Response.json({ ...pr, merge_commit_sha: old });
                    if (scenario === 'несовпадение SHA') return Response.json({ ...pr, merge_commit_sha: base });
                } else if (reads === 2) git('update-ref', ref, merge);
                else if (reads === 3) pr.body = 'edited';
                return Response.json(pr);
            }
            expect(init.method).toBe('GET');
            if (pathname.endsWith('/actions/runs/700')) return Response.json(run);
            expect(pathname).toBe('/repos/example/repo/actions/workflows/pr-validation.yml/runs');
            expect(searchParams.get('event')).toBe('pull_request_target');
            expect(searchParams.get('created')).toBe(`>=${run.created_at}`);
            return Response.json({ total_count: 1, workflow_runs: [run] });
        });
        try {
            if (scenario === 'сдвиг head после расчёта') {
                await expect(describePull(env, trusted)).rejects.toThrow(/ветк/);
                expect(writes).toEqual([]);
                return;
            }
            if (scenario === 'устаревшая база PR' || scenario === 'main ушла после расчёта') {
                await expect(describePull(env, trusted)).rejects.toThrow(/main/);
                expect(writes).toEqual([]);
                expect(reads).toBe(scenario === 'устаревшая база PR' ? 3 : 4);
                return;
            }
            if (scenario === 'конфликт') {
                await expect(describePull(env, trusted)).rejects.toThrow(/конфликт/i);
                expect(writes).toEqual([]);
                return;
            }
            await describePull(env, trusted);
            await describePull(env, trusted);
            expect(writes).toEqual([`edited\n\n<!-- dsh-notes:start -->\n${notes}\n<!-- dsh-notes:end -->`]);
            expect(report).toHaveBeenNthCalledWith(
                1,
                expect.stringMatching(/описании PR #12.*docs\/changes\/.*изменении коммитов или меток.*ручной текст вне блока/)
            );
            expect(vi.mocked(report).mock.calls.flat().join('\n')).not.toMatch(/edited|feature\/a#test|exit 1|echo \$HOME/);
            expect(git('-C', trusted, 'rev-parse', 'HEAD')).toBe(base);
            expect(git('-C', trusted, 'status', '--porcelain')).toBe('');
            await expect(describePull({ ...env, GITHUB_EVENT_NAME: 'pull_request' }, trusted)).rejects.toThrow();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
