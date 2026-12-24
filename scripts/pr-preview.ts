import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { GitHub, type Release } from './github-release.ts';
import { fetchMerge, internalPull, type RunList } from './pr-description.ts';
import { currentPreview, type JobResult, type PreviewPull, type PreviewRun, verifiedJobs } from './preview-run.ts';
import { putPreview } from './preview-state.ts';
import { checkedArchives } from './release-archives.ts';
import { MergeParentsChanged, releaseNotes } from './release-notes.ts';
import { cleanupPreview } from './release-tags.ts';
import { previewVersion, releaseType, stableVersion } from './release-version.ts';

class ChangedBase extends Error {}

export async function publish(
    api: GitHub,
    run: PreviewRun,
    dir: string,
    fetchHead: (number: number) => string | undefined,
    cwd = process.cwd()
) {
    const number = run.pull_requests?.[0]?.number;
    if (!number || !Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt))
        throw new Error('Не подтверждена связь запуска с PR');
    const workflow = await api.request<{ id: number }>('actions/workflows/pr-validation.yml');
    if (workflow.id !== run.workflow_id) throw new Error('Неизвестный процесс проверки PR');
    const results = await api.request<{ total_count: number; jobs: JobResult[] }>(
        `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
    );
    if (results.total_count !== results.jobs.length) throw new Error('Неполный список заданий запуска');

    async function readCurrent() {
        const live = await api.request<PreviewRun>(`actions/runs/${run.id}`);
        const pr = await api.request<PreviewPull>(`pulls/${number}`);
        const current = await currentPreview(api.repository, run, live, pr, (created, page) =>
            api.request<RunList>(
                `actions/workflows/pr-validation.yml/runs?event=pull_request&per_page=100&page=${page}&created=${encodeURIComponent(`>=${created}`)}`
            )
        );
        if (!current || !verifiedJobs(run, pr, results.jobs))
            throw new Error(
                'PR, метки или попытка изменились либо полная проверка не подтверждена. Повторите все задания последнего запуска'
            );
        const branch = pr.head.ref.split('/').map(encodeURIComponent).join('/');
        const base = await api.request<{ ref: string; object: { type: string; sha: string } }>('git/ref/heads/main');
        const head = await api.request<{ ref: string; object: { sha: string; type: string } }>(`git/ref/heads/${branch}`);
        if (head.ref !== `refs/heads/${pr.head.ref}` || head.object.type !== 'commit' || head.object.sha !== run.head_sha)
            throw new Error('Ветка PR изменилась');
        const latest = await api.request<PreviewPull>(`pulls/${number}`);
        if (
            !internalPull(latest, api.repository, pr.number, run.head_sha) ||
            latest.head.ref !== pr.head.ref ||
            !verifiedJobs(run, latest, results.jobs)
        )
            throw new Error('Перед записью изменились PR или метки');
        if (latest.mergeable === false) throw new Error('Конфликт слияния PR');
        if (base.ref !== 'refs/heads/main' || base.object.type !== 'commit' || base.object.sha !== latest.base.sha)
            return { ...latest, mergeable: null };
        return latest;
    }
    const stable = await api.request<Release>('releases/latest');
    if (stable.prerelease || stable.draft || !stableVersion.test(stable.tag_name))
        throw new Error('Не подтверждён последний стабильный выпуск');
    const tag = await api.request<{ ref: string }>(`git/ref/tags/${stable.tag_name}`);
    if (tag.ref !== `refs/tags/${stable.tag_name}`) throw new Error('Не подтверждён тег стабильного выпуска');
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await delay(1000);
        const pr = await readCurrent();
        if (pr.mergeable !== true || !pr.merge_commit_sha) continue;
        const merge = fetchHead(number);
        if (!merge || merge !== pr.merge_commit_sha) continue;
        try {
            const notes = releaseNotes(pr.base.sha, merge, { cwd, head: run.head_sha, skip: releaseType(pr.labels) === 'skip' });
            // GitHub требует Workflows: write даже при публикации через уже созданный тег.
            // Встроенному токену нельзя выдать этот доступ. Не удаляем прежний выпуск перед заведомым отказом.
            const changed = execFileSync(
                'git',
                [
                    '--no-replace-objects',
                    'diff-tree',
                    '-r',
                    '--no-renames',
                    '--name-only',
                    '--diff-filter=AMT',
                    pr.base.sha,
                    run.head_sha,
                    '--',
                    '.github/workflows/'
                ],
                { cwd }
            );
            if (changed.length)
                throw new Error(
                    'Цель меняет GitHub Actions относительно main. У GITHUB_TOKEN нет права Workflows: write. Выпуск не изменён'
                );
            const version = previewVersion(stable.tag_name, pr.labels, number, run.run_number, run.run_attempt);
            const packages = execFileSync('git', ['--no-replace-objects', 'ls-tree', '-d', '--name-only', `${run.head_sha}:packages`], {
                cwd,
                encoding: 'utf8'
            })
                .split('\n')
                .filter(name => /^dsh-[a-z0-9-]+$/.test(name));
            const files = await checkedArchives(dir, version, packages);
            const guard = async () => {
                const current = await readCurrent();
                if (current.base.sha !== pr.base.sha || current.merge_commit_sha !== merge || current.mergeable !== true)
                    throw new ChangedBase();
            };
            await putPreview(api, number, run.head_sha, version, notes, files, guard);
            return number;
        } catch (error) {
            if (!(error instanceof MergeParentsChanged || error instanceof ChangedBase)) throw error;
        }
    }
    throw new Error('Не подтверждён актуальный состав слияния. Повторите проверку PR');
}

if (import.meta.main) {
    const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GH_TOKEN, RUNNER_TEMP } = process.env;
    if (GITHUB_EVENT_NAME !== 'workflow_run' || !GITHUB_EVENT_PATH || !GITHUB_REPOSITORY || !GH_TOKEN || !RUNNER_TEMP)
        throw new Error('Ожидался доверенный запуск публикации PR');
    const { workflow_run, action } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    if (action !== 'completed') throw new Error('Проверка PR не завершена');
    const published = await publish(new GitHub(GITHUB_REPOSITORY, GH_TOKEN), workflow_run, join(RUNNER_TEMP, 'archives'), number =>
        fetchMerge(number, GH_TOKEN, process.cwd())
    );
    cleanupPreview(String(published), GITHUB_REPOSITORY, workflow_run.head_sha);
}
