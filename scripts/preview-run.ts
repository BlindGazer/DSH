import { type DescriptionRun, internalPull, latestAttempt, type Pull, type RunList } from './pr-description.ts';
import { labelDigest } from './release-version.ts';

export interface PreviewRun extends DescriptionRun {
    workflow_id: number;
    conclusion: string;
    repository: { full_name: string };
    head_repository: { full_name: string };
    head_sha: string;
    head_branch: string;
    pull_requests: { number: number; head: { sha: string; ref: string }; base: { ref: string; sha: string } }[];
}

export interface JobResult {
    name: string;
    conclusion: string;
    run_id: number;
    run_attempt: number;
    head_sha: string;
    steps?: { name: string; conclusion: string | null }[];
}

// Успех запуска с пропущенной сборкой недостаточен. Полный повтор обязателен после частичного перезапуска.
export function verifiedJobs(
    run: Pick<PreviewRun, 'id' | 'run_attempt' | 'head_sha'>,
    pr: { labels: Pull['labels']; base: { sha: string } },
    jobs: JobResult[]
): boolean {
    const stages = ['Проверка изменений', 'Статические проверки', 'Сборка', 'Тесты', 'Проверка пакетов', 'Упаковка'];
    return stages.every(stage => {
        const matching = jobs.filter(job => job.name === stage);
        const [job] = matching;
        if (
            matching.length !== 1 ||
            job?.conclusion !== 'success' ||
            job.run_id !== run.id ||
            job.run_attempt !== run.run_attempt ||
            job.head_sha !== run.head_sha
        )
            return false;
        if (stage !== 'Упаковка') return true;
        const checks = job.steps?.filter(step => step.name.startsWith('Сверить базу '));
        return (
            checks?.length === 1 &&
            checks[0]?.conclusion === 'success' &&
            checks[0].name === `Сверить базу [${labelDigest(pr.labels)}] [${pr.base.sha}]`
        );
    });
}

export async function currentPreview(
    repository: string,
    event: PreviewRun,
    live: PreviewRun,
    pr: Pull,
    list: (created: string, page: number) => Promise<RunList>
): Promise<boolean> {
    if (!internalPull(pr, repository, pr.number, event.head_sha) || !/^(?:feature|bugfix)\/.+/.test(pr.head.ref)) return false;
    for (const run of [event, live]) {
        const [link] = run.pull_requests ?? [];
        if (
            !link ||
            run.pull_requests.length !== 1 ||
            link.number !== pr.number ||
            link.head.sha !== pr.head.sha ||
            link.head.ref !== pr.head.ref ||
            link.base.ref !== 'main' ||
            link.base.sha !== pr.base.sha ||
            run.repository.full_name !== repository ||
            run.head_repository?.full_name !== repository ||
            run.head_sha !== pr.head.sha ||
            run.head_branch !== pr.head.ref ||
            run.path !== '.github/workflows/pr-validation.yml' ||
            run.event !== 'pull_request' ||
            run.display_title !== `PR #${pr.number}: pull_request` ||
            run.conclusion !== 'success' ||
            run.status !== 'completed'
        )
            return false;
        for (const field of ['workflow_id', 'id', 'run_number', 'run_attempt'] as const) {
            if (!Number.isSafeInteger(run[field]) || run[field] < 1 || run[field] !== event[field]) return false;
        }
    }
    return latestAttempt(live, list);
}
