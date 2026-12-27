import { describe, expect, test } from 'vitest';
import { currentPreview, verifiedJobs } from './preview-run.ts';
import { labelDigest } from './release-version.ts';

const repository = 'example/repo';
const repo = { full_name: repository, id: 1 };
const head = { repo, sha: 'a'.repeat(40), ref: 'feature/one' };
const base = { repo, sha: 'b'.repeat(40), ref: 'main' };
const pr = {
    number: 42,
    head,
    base,
    state: 'open',
    labels: [{ name: 'release:minor' }],
    body: null,
    merge_commit_sha: 'f'.repeat(40),
    mergeable: true
};
const run = {
    id: 12,
    run_attempt: 2,
    run_number: 30,
    event: 'pull_request',
    conclusion: 'success',
    status: 'completed',
    path: '.github/workflows/pr-validation.yml',
    workflow_id: 7,
    repository: repo,
    head_repository: repo,
    display_title: 'PR #42: pull_request',
    head_branch: head.ref,
    head_sha: head.sha,
    pull_requests: [pr],
    created_at: '2026-01-01T00:00:00Z'
};
const check = { name: `Сверить базу [${labelDigest(pr.labels)}] [${base.sha}]`, conclusion: 'success' };
const jobs = ['Проверка изменений', 'Статические проверки', 'Сборка', 'Тесты', 'Проверка пакетов', 'Упаковка'].map(name => ({
    name,
    steps: name === 'Упаковка' ? [check] : [],
    conclusion: 'success',
    run_id: 12,
    run_attempt: 2,
    head_sha: head.sha
}));

describe('Владелец и актуальность сборки', () => {
    test('каждое задание уникально, а метки и база проверены только в шаге упаковки', () => {
        for (const job of jobs) {
            expect(
                verifiedJobs(
                    run,
                    pr,
                    jobs.filter(row => row !== job)
                )
            ).toBe(false);
            expect(verifiedJobs(run, pr, [...jobs, job])).toBe(false);
        }
        for (const steps of [
            undefined,
            [],
            [check, check],
            [check, { ...check, name: 'Сверить базу [другая]' }],
            [{ ...check, conclusion: 'skipped' }],
            [{ ...check, name: `${check.name} ещё` }]
        ]) {
            expect(
                verifiedJobs(
                    run,
                    pr,
                    jobs.map(({ steps: original, ...row }) =>
                        row.name === 'Упаковка' ? (steps ? { ...row, steps } : row) : { ...row, steps: [...original, check] }
                    )
                )
            ).toBe(false);
        }
    });
    test('требует всю проверку именно этой попытки и снимка меток', () => {
        expect(verifiedJobs(run, pr, jobs)).toBe(true);
        for (const job of jobs)
            for (const change of [
                { conclusion: 'skipped' },
                { run_attempt: 1 },
                { run_id: 1 },
                { head_sha: base.sha },
                { name: 'метки' }
            ]) {
                expect(
                    verifiedJobs(
                        run,
                        pr,
                        jobs.map(row => (row === job ? { ...job, ...change } : row))
                    )
                ).toBe(false);
            }
        expect(verifiedJobs(run, { ...pr, labels: [] }, jobs)).toBe(false);
        expect(verifiedJobs(run, { ...pr, labels: [...pr.labels, { name: 'extra' }] }, jobs)).toBe(false);
    });
    test.each([
        { event: 'pull_request_target' },
        { path: 'fork.yml' },
        { status: 'pending' },
        { conclusion: 'failure' },
        { workflow_id: 77 },
        { id: 44 },
        { run_number: 13 },
        { run_attempt: 3 },
        { head_repository: { ...repo, full_name: 'fork/repo' } },
        { repository: { ...repo, full_name: 'fork/repo' } },
        { head_sha: base.sha },
        { head_branch: 'feature/two' },
        { pull_requests: [] },
        { pull_requests: [pr, pr] },
        { display_title: 'PR #421: pull_request' }
    ])('не доверяет изменению запуска %j', async change => {
        expect(
            await currentPreview(repository, run, { ...run, ...change }, pr, async () => ({ total_count: 1, workflow_runs: [run] }))
        ).toBe(false);
    });
    test('после смены базы с тем же head требует новой проверки и не доверяет старой упаковке', async () => {
        const current = (pull: typeof pr) =>
            currentPreview(repository, run, run, pull, async () => ({ total_count: 1, workflow_runs: [run] }));
        const shifted = { ...pr, base: { ...base, sha: 'e'.repeat(40) } };
        expect(await current(shifted)).toBe(false);
        expect(verifiedJobs(run, shifted, jobs)).toBe(false);
        for (const pull of [
            { ...pr, base: { ...base, ref: 'other' } },
            { ...pr, state: 'closed' },
            { ...pr, head: { ...head, sha: base.sha } },
            { ...pr, head: { ...head, repo: { ...repo, full_name: 'fork/repo' } } }
        ])
            expect(await current(pull)).toBe(false);
    });
    test('более новый запуск того же PR исключает старый даже после повторного открытия или смены метки без смены SHA', async () => {
        const next = { ...run, id: 13, run_number: 31, status: 'queued' };
        const isCurrent = (other: typeof run) =>
            currentPreview(repository, run, run, pr, async () => ({ total_count: 2, workflow_runs: [other, run] }));
        expect(await isCurrent(next)).toBe(false);
        expect(await isCurrent({ ...next, display_title: 'PR #43: pull_request', pull_requests: [{ ...pr, number: 43 }] })).toBe(true);
    });
});
