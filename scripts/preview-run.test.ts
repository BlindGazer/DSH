import { describe, expect, test } from 'vitest';
import { GitHub } from './github-release.ts';
import { cancelOlder, currentPull, StaleAttempt } from './preview-run.ts';

const repo = { full_name: 'example/repo' };
const head = { repo, sha: 'a'.repeat(40), ref: 'feature/one' };
const base = { repo, sha: 'b'.repeat(40), ref: 'main' };
const pr = { number: 42, head, base, state: 'open', labels: [], body: null, merge_commit_sha: 'f'.repeat(40), mergeable: true };
const expected = { id: 12, attempt: 2, number: 42, tools: base.sha, head: head.sha, ref: head.ref, source: repo.full_name };
const run = {
    id: expected.id,
    run_attempt: expected.attempt,
    run_number: 30,
    event: 'pull_request_target',
    conclusion: null,
    status: 'in_progress',
    path: '.github/workflows/pr-validation.yml',
    workflow_id: 7,
    repository: repo,
    head_repository: repo,
    display_title: 'любой заголовок',
    head_branch: head.ref,
    head_sha: head.sha,
    pull_requests: [pr],
    created_at: '2026-01-01T00:00:00Z'
};
const old = { ...run, id: 11, run_number: 29, head_sha: 'c'.repeat(40), run_attempt: 1 };
const next = { ...run, id: 13, run_number: 31, status: 'queued' };

function fixture() {
    const state = {
        current: structuredClone(run),
        pull: structuredClone(pr),
        recent: [run],
        jobs: [] as object[],
        jobTotal: undefined as number | undefined,
        active: [old],
        previous: structuredClone(old),
        writes: [] as string[],
        pages: [] as number[],
        total: 0,
        conflict: '',
        moved: false,
        fork: false
    };
    const api = new GitHub(repo.full_name, 'test', async (url, init) => {
        const { pathname, searchParams } = new URL(String(url));
        const path = pathname.slice('/repos/example/repo/'.length);
        if (init?.method !== 'GET') {
            state.writes.push(`${init?.method} ${path}`);
            if (state.conflict) {
                if (state.conflict !== 'active') Object.assign(state.previous, { status: 'completed', conclusion: 'success' });
                if (state.conflict === 'retry') state.previous.run_attempt++;
                if (state.conflict === 'moved') state.pull.head.sha = old.head_sha;
                return new Response(null, { status: 409 });
            }
            return new Response(null, { status: 202 });
        }
        if (path === 'actions/workflows/pr-validation.yml') return Response.json({ id: 7 });
        if (path === 'actions/runs/12') return Response.json(state.current);
        if (path === 'actions/runs/12/attempts/2/jobs') {
            expect(searchParams.get('per_page')).toBe('100');
            return Response.json({ total_count: state.jobTotal ?? state.jobs.length, jobs: state.jobs });
        }
        if (path === 'actions/runs/11') {
            if (state.moved) state.pull.head.sha = old.head_sha;
            return Response.json(state.previous);
        }
        if (path === 'pulls/42') return Response.json(state.pull);
        if (path === 'git/ref/heads/main') return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: base.sha } });
        if (path === 'git/ref/heads/feature/one' && !state.fork)
            return Response.json({ ref: 'refs/heads/feature/one', object: { type: 'commit', sha: head.sha } });
        if (path !== 'actions/workflows/pr-validation.yml/runs') throw new Error(path);
        expect(searchParams.get('event')).toBe('pull_request_target');
        const status = searchParams.get('status');
        const page = Number(searchParams.get('page'));
        if (status) {
            const rows = state.active.filter(row => row.status === status);
            return Response.json({ total_count: rows.length, workflow_runs: rows });
        }
        expect(searchParams.get('created')).toBe(`>=${run.created_at}`);
        state.pages.push(page);
        return Response.json({
            total_count: state.total || state.recent.length,
            workflow_runs: state.recent.slice((page - 1) * 100, page * 100)
        });
    });
    return { api, state };
}

describe('Принадлежность, актуальность и адресная отмена', () => {
    test.each([
        { event: 'pull_request' },
        { path: 'fork.yml' },
        { status: 'pending' },
        { conclusion: 'failure' },
        { workflow_id: 77 },
        { id: 44 },
        { run_number: 13 },
        { run_attempt: 3 },
        { head_repository: { full_name: 'fork/repo' } },
        { repository: { full_name: 'fork/repo' } },
        { head_sha: base.sha },
        { head_branch: 'feature/two' },
        { pull_requests: [] },
        { pull_requests: [pr, pr] },
        { pull_requests: [{ ...pr, number: 43 }] },
        { pull_requests: [{ ...pr, base: { ...base, sha: head.sha } }] }
    ])('отклоняет неподтверждённый запуск %j', async change => {
        const { api, state } = fixture();
        Object.assign(state.current, change);
        await expect(cancelOlder(api, expected)).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });

    test.each([
        { base: { ...base, ref: 'dev' } },
        { base: { ...base, sha: head.sha } },
        { state: 'closed' },
        { number: 43 },
        { head: { ...head, sha: base.sha } },
        { head: { ...head, repo: null } },
        { head: { ...head, ref: 'bugfix/one' } },
        { head: { ...head, repo: { full_name: 'fork/repo' } } }
    ])('отклоняет изменённый запрос %j', async change => {
        const { api, state } = fixture();
        Object.assign(state.pull, change);
        await expect(cancelOlder(api, expected)).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });

    test('не использует заголовок запуска и не отменяет чужой запрос с тем же именем', async () => {
        const { api, state } = fixture();
        state.current.display_title = 'другой заголовок';
        const other = { ...pr, number: 43 };
        state.recent.push({ ...next, pull_requests: [other] });
        state.active.push({ ...old, id: 10, pull_requests: [other] }, { ...old, id: 9, pull_requests: [] });
        await cancelOlder(api, expected);
        expect(state.writes).toEqual(['POST actions/runs/11/cancel']);
    });

    test('внешняя проверка не требует существования одноимённой ветки в основном репозитории', async () => {
        const { api, state } = fixture();
        state.fork = true;
        const fork = { full_name: 'fork/repo' };
        state.pull.head.repo = fork;
        state.current.head_repository = fork;
        state.current.pull_requests = [];
        state.recent = [state.current];
        await cancelOlder(api, { ...expected, source: fork.full_name });
        expect(state.writes).toEqual([]);
    });

    test('при повторе старого запуска новая вершина остаётся в работе, в том числе при запоздалом событии', async () => {
        const { api, state } = fixture();
        state.pull.head.sha = old.head_sha;
        await expect(cancelOlder(api, expected)).rejects.toThrow(StaleAttempt);
        expect(state.writes).toEqual([]);
        state.pull.head.sha = head.sha;
        state.recent.push({ ...next, head_sha: old.head_sha });
        await cancelOlder(api, expected);
        expect(state.writes).toEqual(['POST actions/runs/11/cancel']);
    });

    test('состояние очереди допускается только с однозначным выполняемым заданием этой попытки', async () => {
        const { api, state } = fixture();
        const job = {
            run_id: expected.id,
            run_attempt: expected.attempt,
            head_sha: expected.head,
            name: 'Обновление описания',
            status: 'in_progress',
            conclusion: null
        };
        const check = () => currentPull(api, expected, 'description');
        for (const status of ['requested', 'waiting', 'pending', 'queued']) {
            state.current.status = status;
            state.jobs = [job];
            await expect(check()).resolves.toMatchObject({ pr });
        }
        for (const change of [
            { name: 'Расчёт версии' },
            { run_id: 44 },
            { run_attempt: 1 },
            { head_sha: base.sha },
            { status: 'queued' },
            { conclusion: 'cancelled' }
        ]) {
            state.jobs = [{ ...job, ...change }];
            await expect(check()).rejects.toThrow(StaleAttempt);
        }
        state.jobs = [job, job];
        await expect(check()).rejects.toThrow(StaleAttempt);
        state.jobs = [job];
        state.jobTotal = 2;
        await expect(check()).rejects.toThrow(/полный список заданий/);
        state.jobTotal = 1;
        state.current.status = 'completed';
        await expect(check()).rejects.toThrow(StaleAttempt);
        state.current.status = 'queued';
        state.recent.push(next);
        await expect(check()).rejects.toThrow(/новая проверка/);
        expect(state.writes).toEqual([]);
    });

    test('повтор с тем же коммитом не вытесняет новый запуск, даже со следующей страницы', async () => {
        const { api, state } = fixture();
        state.recent.push(...Array.from({ length: 99 }, (_, i) => ({ ...old, id: 100 + i })), next);
        await expect(cancelOlder(api, expected)).rejects.toThrow(StaleAttempt);
        expect(state.pages).toEqual([1, 2]);
        expect(state.writes).toEqual([]);
    });

    test.each(['completed', 'active', 'retry', 'moved'])('конфликт при отмене: %s', async conflict => {
        const { api, state } = fixture();
        state.conflict = conflict;
        const result = cancelOlder(api, expected);
        if (conflict === 'completed') await expect(result).resolves.toBeUndefined();
        else await expect(result).rejects.toThrow();
        expect(state.writes).toEqual(['POST actions/runs/11/cancel']);
    });

    test('перечитывает состояние обеих попыток до отмены', async () => {
        const { api, state } = fixture();
        state.previous.run_attempt++;
        await cancelOlder(api, expected);
        state.previous.run_attempt--;
        state.moved = true;
        await expect(cancelOlder(api, expected)).rejects.toThrow(StaleAttempt);
        expect(state.writes).toEqual([]);
    });

    test('не принимает неполный список за подтверждение актуальности', async () => {
        const { api, state } = fixture();
        for (const total of [1001, 2]) {
            state.total = total;
            await expect(currentPull(api, expected)).rejects.toThrow(/полноту/);
        }
        state.total = 0;
        state.recent = [old];
        await expect(currentPull(api, expected)).rejects.toThrow(/попытки/);
        state.recent = [run, run];
        await expect(currentPull(api, expected)).rejects.toThrow(/страница/);
    });
});
