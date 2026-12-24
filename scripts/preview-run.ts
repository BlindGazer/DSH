import { type DescriptionRun, internalPull, latestAttempt, type Pull, type RunList } from './pr-description.ts';
import { labelDigest } from './release-version.ts';

export interface PreviewPull extends Pull {
    head: Pull['head'] & { ref: string };
}

export interface PreviewRun extends DescriptionRun {
    workflow_id: number;
    conclusion: string;
    repository: { full_name: string };
    head_repository: { full_name: string };
    head_sha: string;
    head_branch: string;
    pull_requests: { number: number; head: { sha: string; ref: string }; base: { ref: string } }[];
}

export interface JobResult {
    name: string;
    conclusion: string;
    run_id: number;
    run_attempt: number;
    head_sha: string;
}

// Успех запуска с пропущенной сборкой недостаточен. Полный повтор обязателен после частичного перезапуска.
export function verifiedJobs(run: PreviewRun, pr: Pull, jobs: JobResult[]): boolean {
    const stages = [
        'Проверка заметок и версий',
        'Анализ исходников',
        'Сборка и тестирование',
        `Упаковка проверенных пакетов [${labelDigest(pr.labels)}]`
    ];
    return stages.every(stage => {
        const matching = jobs.filter(job => job.name === stage || job.name === `Проверка коммита PR / ${stage}`);
        const [job] = matching;
        return (
            matching.length === 1 &&
            job?.conclusion === 'success' &&
            job.run_id === run.id &&
            job.run_attempt === run.run_attempt &&
            job.head_sha === run.head_sha
        );
    });
}

export async function currentPreview(
    repository: string,
    event: PreviewRun,
    live: PreviewRun,
    pr: PreviewPull,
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
