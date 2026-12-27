import { readFileSync } from 'node:fs';
import { GitHub } from './github-release.ts';
import { runStep } from './release-summary.ts';

interface Run {
    id: number;
    run_attempt: number;
    workflow_id: number;
    repository: { full_name: string };
    path: string;
    event: string;
    status: string;
    head_sha: string;
}

interface Job {
    run_id: number;
    run_attempt: number;
    name: string;
    head_sha: string;
    conclusion: string | null;
}

const checks = ['Расчёт версии', 'Статические проверки', 'Сборка', 'Тесты', 'Проверка пакетов'];

// При частичном повторе needs может вернуть успех из предыдущей попытки. Проверяем именно выполненные задания.
export async function verifyAttempt(
    api: GitHub,
    id: number,
    attempt: number,
    head: string,
    stable: boolean,
    stage: 'pack' | 'publish' = 'publish'
) {
    if (![id, attempt].every(n => Number.isSafeInteger(n) && n > 0) || !/^(?!0{40}$)[a-f0-9]{40}$/.test(head)) {
        throw new Error('Нужны идентификатор запуска, номер попытки и вершина запроса');
    }
    const workflow = stable ? 'release.yml' : 'pr-validation.yml';
    const path = `actions/runs/${id}`;
    const [definition, run, result] = await Promise.all([
        api.request<{ id: number }>(`actions/workflows/${workflow}`),
        api.request<Run>(path),
        api.request<{ total_count: number; jobs: Job[] }>(`${path}/attempts/${attempt}/jobs?per_page=100`)
    ]);
    if (
        !Number.isSafeInteger(definition.id) ||
        definition.id <= 0 ||
        run.workflow_id !== definition.id ||
        run.repository.full_name !== api.repository ||
        run.path !== `.github/workflows/${workflow}` ||
        run.event !== 'pull_request_target' ||
        run.status !== 'in_progress' ||
        run.id !== id ||
        run.run_attempt !== attempt ||
        run.head_sha !== head ||
        result.total_count !== result.jobs.length
    )
        throw new Error('Не подтверждены процесс, попытка или полный список заданий');
    const required = stable ? [...checks] : ['Проверка изменений', 'Обновление описания', ...checks];
    if (stage === 'publish') required.push('Упаковка');
    for (const name of required) {
        const matches = result.jobs.filter(job => job.name === name);
        const job = matches[0];
        if (
            matches.length !== 1 ||
            job?.run_id !== id ||
            job.run_attempt !== attempt ||
            job.head_sha !== head ||
            job.conclusion !== 'success'
        ) {
            throw new Error(`Не подтверждено задание «${name}» текущей попытки. Повторите все задания`);
        }
    }
}

async function main() {
    const { GITHUB_EVENT_PATH, GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GH_TOKEN, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = process.env;
    if (!GITHUB_EVENT_PATH || GITHUB_EVENT_NAME !== 'pull_request_target' || !GITHUB_REPOSITORY || !GH_TOKEN) {
        throw new Error('Нет контекста доверенной публикации');
    }
    const event: { action: string; pull_request: { head: { sha: string } } } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    await verifyAttempt(
        new GitHub(GITHUB_REPOSITORY, GH_TOKEN),
        Number(GITHUB_RUN_ID),
        Number(GITHUB_RUN_ATTEMPT),
        event.pull_request.head.sha,
        event.action === 'closed',
        process.argv[2] === 'pack' ? 'pack' : 'publish'
    );
}

if (import.meta.main) await runStep(main, 'Нельзя подтвердить проверки текущей попытки. Повторите все задания.');
