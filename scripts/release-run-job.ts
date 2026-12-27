import type { GitHub } from './github-release.ts';

export interface RunJob {
    run_id: number;
    run_attempt: number;
    name: string;
    head_sha: string;
    status: string;
    conclusion: string | null;
}

interface RunState {
    id: number;
    run_attempt: number;
    head_sha: string;
    status: string;
    conclusion: string | null;
}

export const queuedRunStatuses = ['requested', 'waiting', 'pending', 'queued'];

export async function attemptJobs(api: GitHub, id: number, attempt: number) {
    const { total_count, jobs } = await api.request<{ total_count: number; jobs: RunJob[] }>(
        `actions/runs/${id}/attempts/${attempt}/jobs?per_page=100`
    );
    if (total_count !== jobs.length) throw new Error('Не подтверждён полный список заданий текущей попытки');
    return jobs;
}

export function matchesRun(job: RunJob, run: RunState) {
    return job.run_id === run.id && job.run_attempt === run.run_attempt && job.head_sha === run.head_sha;
}

export async function isRunning(api: GitHub, run: RunState, name: string, jobs?: RunJob[]) {
    if (run.conclusion !== null) return false;
    if (run.status === 'in_progress') return true;
    if (!queuedRunStatuses.includes(run.status)) return false;
    // Сводное состояние может отражать ожидание другого задания. Тогда подтверждаем именно выполняемое задание этой попытки.
    const matches = (jobs ?? (await attemptJobs(api, run.id, run.run_attempt))).filter(job => job.name === name);
    const [job] = matches;
    return matches.length === 1 && job !== undefined && matchesRun(job, run) && job.status === 'in_progress' && job.conclusion === null;
}
