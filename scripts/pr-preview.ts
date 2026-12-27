import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkWorkflowAccess, GitHub } from './github-release.ts';
import { selectChanges } from './pr-changes.ts';
import { fetchMerge, internalPull, type Pull, type RunList } from './pr-description.ts';
import { currentPreview, type JobResult, type PreviewRun, verifiedJobs } from './preview-run.ts';
import { putPreview } from './preview-state.ts';
import { releaseNotes } from './release-notes.ts';
import { report } from './release-summary.ts';
import { retireLegacy } from './release-tags.ts';
import { latestStable, previewTag, previewVersion, releaseType } from './release-version.ts';

export async function publish(
    api: GitHub,
    run: PreviewRun,
    dir: string | undefined,
    fetchHead: (number: number) => string | undefined,
    cwd = process.cwd()
) {
    const number = run.pull_requests?.[0]?.number;
    if (!number || !Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt))
        throw new Error('Не подтверждена связь запуска с PR');
    report(
        dir === undefined
            ? `**PR #${number}.** Проверяем состав изменений, метки и результат сборки перед скачиванием архивов для GitHub Releases.`
            : `**PR #${number}.** Сверяем заметки, версии и содержимое архивов \`.tgz\` перед публикацией предварительного выпуска в GitHub Releases.`
    );
    const workflow = await api.request<{ id: number }>('actions/workflows/pr-validation.yml');
    if (workflow.id !== run.workflow_id) throw new Error('Неизвестный процесс проверки PR');
    const source = await api.request<Pull>(`pulls/${number}`);
    if (!internalPull(source, api.repository, number, run.head_sha) || source.head.ref !== run.head_branch) throw new Error('Изменился PR');
    const type = releaseType(source.labels);
    const tools = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    if (tools !== source.base.sha || tools !== run.pull_requests[0]?.base.sha) throw new Error('Изменилась main. Повторите проверку PR');
    const changes = selectChanges(tools, run.head_sha, cwd);
    if (type === 'skip' || !changes.project) {
        report(
            type === 'skip'
                ? 'Публикация пропущена: метка `release:skip` запрещает выпуск пакетов.'
                : `Публикация пропущена. ${changes.reason}`
        );
        return false;
    }
    if (changes.tooling) throw new Error('Средства выпуска требуют отдельного PR с release:skip');
    const results = await api.request<{ total_count: number; jobs: JobResult[] }>(
        `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
    );
    if (results.total_count !== results.jobs.length) throw new Error('Неполный список заданий запуска');

    async function readCurrent() {
        const live = await api.request<PreviewRun>(`actions/runs/${run.id}`);
        const pr = await api.request<Pull>(`pulls/${number}`);
        const current = await currentPreview(api.repository, run, live, pr, (created, page) =>
            api.request<RunList>(
                `actions/workflows/pr-validation.yml/runs?event=pull_request&per_page=100&page=${page}&created=${encodeURIComponent(`>=${created}`)}`
            )
        );
        if (!current || releaseType(pr.labels) === 'skip' || !verifiedJobs(run, pr, results.jobs))
            throw new Error(
                'PR, метки или попытка изменились либо полная проверка не подтверждена. Повторите все задания последнего запуска'
            );
        const branch = pr.head.ref.split('/').map(encodeURIComponent).join('/');
        const base = await api.request<{ ref: string; object: { type: string; sha: string } }>('git/ref/heads/main');
        const head = await api.request<{ ref: string; object: { sha: string; type: string } }>(`git/ref/heads/${branch}`);
        if (head.ref !== `refs/heads/${pr.head.ref}` || head.object.type !== 'commit' || head.object.sha !== run.head_sha)
            throw new Error('Ветка PR изменилась');
        const latest = await api.request<Pull>(`pulls/${number}`);
        if (
            !internalPull(latest, api.repository, pr.number, run.head_sha) ||
            latest.head.ref !== pr.head.ref ||
            !verifiedJobs(run, latest, results.jobs)
        )
            throw new Error('Перед записью изменились PR или метки');
        if (latest.mergeable === false) throw new Error('Конфликт слияния PR');
        if (
            base.ref !== 'refs/heads/main' ||
            base.object.type !== 'commit' ||
            base.object.sha !== latest.base.sha ||
            latest.base.sha !== pr.base.sha
        )
            throw new Error('Изменилась main. Нужна свежая проверка PR');
        return latest;
    }
    const pr = await readCurrent();
    checkWorkflowAccess(pr.base.sha, run.head_sha, cwd);
    // До скачивания не загружаем зависимости проверки архивов. После скачивания вновь проверяем тот же запуск.
    if (dir === undefined) {
        report(`Проверка PR пройдена. Получим архивы запуска ${run.id}, попытка ${run.run_attempt}.`);
        return true;
    }
    const merge = fetchHead(number);
    if (!merge || pr.mergeable !== true || merge !== pr.merge_commit_sha)
        throw new Error('Не подтверждён актуальный состав слияния. Повторите проверку PR');
    const notes = releaseNotes(pr.base.sha, merge, { cwd, head: run.head_sha });
    const stable = await latestStable(api);
    const version = previewVersion(stable, pr.labels, pr.head.ref);
    const { checkedSourceArchives } = await import('./release-archives.ts');
    const files = await checkedSourceArchives(dir, version, run.head_sha, cwd);
    report(
        `Заметки и архивы проверены. Версия: \`${version}\`. Архивов: ${files.size}. После публикации проверим каждую ссылку на скачивание.`
    );
    const guard = async () => {
        const current = await readCurrent();
        if (
            current.base.sha !== pr.base.sha ||
            current.merge_commit_sha !== merge ||
            current.mergeable !== true ||
            (await latestStable(api)) !== stable
        )
            throw new Error('Изменился состав слияния или стабильный выпуск. Повторите проверку PR');
    };
    const confirmed = await putPreview(api, number, run.head_sha, version, notes, files, guard, previewTag(pr.head.ref)).catch(error => {
        report(`Не удалось подтвердить публикацию и доступность архивов. Прежний выпуск \`pr-${number}\` не удаляли.`);
        throw error;
    });
    await retireLegacy(api, number, confirmed);
    return true;
}

if (import.meta.main) {
    const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GH_TOKEN, RUNNER_TEMP } = process.env;
    if (GITHUB_EVENT_NAME !== 'workflow_run' || !GITHUB_EVENT_PATH || !GITHUB_REPOSITORY || !GH_TOKEN || !RUNNER_TEMP)
        throw new Error('Ожидался доверенный запуск публикации PR');
    const { workflow_run, action } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    if (action !== 'completed') throw new Error('Проверка PR не завершена');
    const preflight = process.argv[2] === 'select';
    const publishable = await publish(
        new GitHub(GITHUB_REPOSITORY, GH_TOKEN),
        workflow_run,
        preflight ? undefined : join(RUNNER_TEMP, 'archives'),
        number => fetchMerge(number, GH_TOKEN, process.cwd())
    ).catch(error => {
        report(
            preflight
                ? 'Не удалось подтвердить условия публикации. Архивы не скачаны.'
                : 'Задание остановлено. Проверьте последний результат и ошибку в журнале шага.'
        );
        throw error;
    });
    if (preflight) {
        if (!process.env.GITHUB_OUTPUT) throw new Error('Нет выходных данных отбора');
        appendFileSync(process.env.GITHUB_OUTPUT, `publish=${publishable}\n`);
    }
}
