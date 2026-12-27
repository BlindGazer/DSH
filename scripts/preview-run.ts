import type { GitHub } from './github-release.ts';
import { isRunning, queuedRunStatuses } from './release-run-job.ts';
import type { Label } from './release-version.ts';

export interface Pull {
    number: number;
    state: string;
    body: string | null;
    head: { sha: string; ref: string; repo: { full_name: string } | null };
    base: { sha: string; ref: string; repo: { full_name: string } };
    labels: Label[];
    mergeable?: boolean | null;
    merge_commit_sha: string | null;
}

export interface Attempt {
    id: number;
    attempt: number;
    number: number;
    tools: string;
    head: string;
    ref: string;
    source: string;
}

interface Run {
    id: number;
    workflow_id: number;
    run_number: number;
    run_attempt: number;
    event: string;
    path: string;
    status: string;
    conclusion: string | null;
    created_at: string;
    repository: { full_name: string };
    head_repository: { full_name: string } | null;
    head_sha: string;
    head_branch: string;
    pull_requests: { number: number; head: { ref: string; sha: string }; base: { ref: string; sha: string } }[];
}

export const commit = /^(?!0{40}$)[a-f0-9]{40}$/;
const workflow = 'actions/workflows/pr-validation.yml';
export const previewJob = {
    metadata: 'Проверка изменений',
    description: 'Обновление описания',
    version: 'Расчёт версии',
    publish: 'Публикация',
    cleanup: 'Очистка'
} as const;
type PreviewStage = keyof typeof previewJob;
export const positive = (value: number) => Number.isSafeInteger(value) && value > 0;

export class StaleAttempt extends Error {}

function belongs(run: Run, repository: string, workflowId: number, expected: Attempt) {
    return (
        positive(run.id) &&
        positive(run.run_number) &&
        positive(run.run_attempt) &&
        run.path === '.github/workflows/pr-validation.yml' &&
        run.event === 'pull_request_target' &&
        run.workflow_id === workflowId &&
        run.repository.full_name === repository &&
        run.head_repository?.full_name === expected.source &&
        run.head_branch === expected.ref &&
        commit.test(run.head_sha)
    );
}

function linked(run: Run, expected: Attempt) {
    const [link] = run.pull_requests;
    return run.pull_requests.length === 1 && link?.number === expected.number && link.base.ref === 'main' && link.head.ref === expected.ref;
}

async function listRuns(api: GitHub, filter: string) {
    const runs = new Map<number, Run>();
    let total: number | undefined;
    for (let page = 1; page <= 10; page++) {
        const result = await api.request<{ total_count: number; workflow_runs: Run[] }>(
            `${workflow}/runs?event=pull_request_target&per_page=100&page=${page}&${filter}`
        );
        total ??= result.total_count;
        if (!Number.isSafeInteger(total) || total > 1000 || total !== result.total_count) break;
        for (const run of result.workflow_runs) {
            if (runs.has(run.id) || !positive(run.id) || !positive(run.run_number)) throw new Error('Неоднозначная страница запусков');
            runs.set(run.id, run);
        }
        if (runs.size === total) return runs;
        if (!result.workflow_runs.length || runs.size > total) break;
    }
    throw new Error('Не удалось подтвердить полноту списка запусков Actions');
}

async function currentRun(api: GitHub, expected: Attempt, stage: PreviewStage) {
    const [{ id }, run] = await Promise.all([api.request<{ id: number }>(workflow), api.request<Run>(`actions/runs/${expected.id}`)]);
    const [link] = run.pull_requests;
    // Для сторонней копии GitHub может не вернуть связь. У неё нет права изменять описание и выпуски.
    if (
        !positive(id) ||
        !belongs(run, api.repository, id, expected) ||
        run.id !== expected.id ||
        run.head_sha !== expected.head ||
        !Number.isFinite(Date.parse(run.created_at)) ||
        ((expected.source === api.repository || run.pull_requests.length !== 0) &&
            (!linked(run, expected) || link?.head.sha !== expected.head || link.base.sha !== expected.tools))
    )
        throw new Error('Не подтверждена принадлежность запуска проверяемому запросу');
    if (run.run_attempt !== expected.attempt || !(await isRunning(api, run, previewJob[stage]))) {
        throw new StaleAttempt(`Задание «${previewJob[stage]}» текущей попытки не выполняется (состояние запуска: ${run.status})`);
    }

    const recent = await listRuns(api, `created=${encodeURIComponent(`>=${run.created_at}`)}`);
    const snapshot = recent.get(run.id);
    if (!snapshot || snapshot.run_number !== run.run_number || snapshot.run_attempt !== run.run_attempt)
        throw new Error('Нет актуальной попытки в списке запусков');
    for (const other of recent.values()) {
        // Запоздалое событие другой ревизии не вытесняет проверку действующей вершины.
        if (other.run_number <= run.run_number || other.head_sha !== expected.head || !belongs(other, api.repository, id, expected))
            continue;
        if (linked(other, expected) || !other.pull_requests.length) throw new StaleAttempt('Есть новая проверка этой вершины');
        if (other.pull_requests.some(item => item.number === expected.number)) throw new Error('Неоднозначная связь нового запуска');
    }
    return run;
}

async function branch(api: GitHub, name: string) {
    if (!name || name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Не указана ветка');
    const ref = await api.request<{ ref: string; object: { type: string; sha: string } }>(
        `git/ref/heads/${name.split('/').map(encodeURIComponent).join('/')}`
    );
    if (ref.ref !== `refs/heads/${name}` || ref.object.type !== 'commit' || !commit.test(ref.object.sha))
        throw new Error('Не подтверждена ссылка ветки');
    return ref.object.sha;
}

export async function currentPull(api: GitHub, expected: Attempt, stage: PreviewStage = 'metadata') {
    const internal = expected.source === api.repository;
    const [run, base, head] = await Promise.all([
        currentRun(api, expected, stage),
        branch(api, 'main'),
        internal ? branch(api, expected.ref) : expected.head
    ]);
    if (base !== expected.tools) throw new Error('Изменилась main. Обновите ветку и повторите проверку');
    if (head !== expected.head) throw new StaleAttempt('Исходная ветка изменилась');
    // Читаем последним: ручной текст и метка могут измениться во время проверки запуска.
    const pr = await api.request<Pull>(`pulls/${expected.number}`);
    if (
        pr.number !== expected.number ||
        pr.head.repo?.full_name !== expected.source ||
        pr.head.ref !== expected.ref ||
        pr.base.repo.full_name !== api.repository
    )
        throw new Error('Не подтверждены номер запроса, ветка или репозиторий');
    if (pr.state !== 'open' || pr.base.ref !== 'main' || pr.head.sha !== expected.head)
        throw new StaleAttempt('Запрос закрыт либо изменилась его вершина или целевая ветка');
    if (pr.base.sha !== base) throw new Error('Запрос и main указывают на разные коммиты базы');
    return { pr, run };
}

// Вызывается только под общей блокировкой с пишущими заданиями. Не отменяем по одному названию ветки.
export async function cancelOlder(api: GitHub, expected: Attempt) {
    const { run } = await currentPull(api, expected);
    const statuses = [...queuedRunStatuses, 'in_progress'];
    const cancelled = new Set<number>();
    const stale = (other: Run) =>
        other.run_number < run.run_number &&
        other.id !== run.id &&
        !cancelled.has(other.id) &&
        other.conclusion === null &&
        statuses.includes(other.status) &&
        belongs(other, api.repository, run.workflow_id, expected) &&
        linked(other, expected);
    for (const status of statuses) {
        const older = await listRuns(api, `status=${status}`);
        for (const previous of older.values()) {
            if (!stale(previous)) continue;
            const live = await api.request<Run>(`actions/runs/${previous.id}`);
            if (
                !stale(live) ||
                live.id !== previous.id ||
                live.run_number !== previous.run_number ||
                live.run_attempt !== previous.run_attempt ||
                live.head_sha !== previous.head_sha
            )
                continue;
            await currentPull(api, expected);
            const path = `actions/runs/${live.id}`;
            try {
                await api.request(`${path}/cancel`, 'POST');
            } catch (error) {
                if (!(error instanceof Error) || error.message !== `GitHub POST ${path}/cancel: HTTP 409`) throw error;
                const finished = await api.request<Run>(path);
                if (
                    !belongs(finished, api.repository, run.workflow_id, expected) ||
                    finished.id !== live.id ||
                    finished.run_attempt !== live.run_attempt ||
                    finished.run_number !== live.run_number ||
                    finished.head_sha !== live.head_sha ||
                    finished.status !== 'completed' ||
                    !finished.conclusion
                )
                    throw error;
                await currentPull(api, expected);
            }
            cancelled.add(live.id);
        }
    }
}
