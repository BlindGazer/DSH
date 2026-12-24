import { execFileSync } from 'node:child_process';
import type { GitHub, Release } from './github-release.ts';
import { type Activity, directOwner, historyPath } from './release-history.ts';
import { releaseNotes } from './release-notes.ts';
import { releaseSnapshot } from './release-snapshot.ts';
import { type Label, labelDigest, nextVersion, releaseType, stableVersion } from './release-version.ts';

export interface MergeEvent {
    repository: string;
    number: number;
    labels: Label[];
    after: string;
}

export interface StablePlan extends MergeEvent {
    before: string;
    previous: string;
    version: string;
    snapshot: string;
}

interface Closed {
    action?: string;
    repository?: { full_name: string; default_branch: string };
    number?: number;
    pull_request?: {
        number: number;
        state: string;
        merged: boolean;
        base: { ref: string; repo: { full_name: string } };
        merge_commit_sha: string | null;
        labels: Label[];
    };
}

export const commitId = /^[0-9a-f]{40}$/;

export function closedEvent(repository: string, event: Closed): MergeEvent | undefined {
    const pr = event.pull_request;
    if (event.action !== 'closed' || pr?.merged !== true || pr.base.ref !== 'main') return;
    if (
        event.repository?.full_name !== repository ||
        event.repository.default_branch !== 'main' ||
        pr.base.repo.full_name !== repository ||
        pr.state !== 'closed' ||
        !Number.isSafeInteger(pr.number) ||
        pr.number < 1 ||
        event.number !== pr.number ||
        !pr.merge_commit_sha ||
        !commitId.test(pr.merge_commit_sha)
    ) {
        throw new Error('Не подтверждены репозиторий, PR и результат слияния');
    }
    labelDigest(pr.labels);
    return { repository, number: pr.number, after: pr.merge_commit_sha, labels: pr.labels };
}

// Не отправляем авторизацию по URL из Link. Переносим только непрозрачный курсор.
function cursor(link: string | null): string | undefined {
    const next = link?.split(',').find(part => /;\s*rel="next"/.test(part));
    if (!next) return;
    const url = new URL(/<([^>]+)>/.exec(next)?.[1] ?? '');
    if (url.origin !== 'https://api.github.com' || !url.pathname.endsWith('/activity'))
        throw new Error('Неизвестный источник истории main');
    for (const key of ['after', 'before']) {
        const value = url.searchParams.get(key);
        if (value) return `&${key}=${encodeURIComponent(value)}`;
    }
    throw new Error('Нет курсора следующей страницы истории main');
}

export async function mainHistory(api: GitHub, start: string): Promise<Activity[]> {
    if (!commitId.test(start)) throw new Error('После проверки на реальных событиях задайте полный DSH_RELEASE_BASE_SHA');
    const repo = await api.request<{ full_name: string; default_branch: string }>('');
    const ref = await api.request<{ ref: string; object: { sha: string; type: string } }>('git/ref/heads/main');
    if (
        repo.full_name !== api.repository ||
        repo.default_branch !== 'main' ||
        ref.ref !== 'refs/heads/main' ||
        ref.object.type !== 'commit' ||
        !commitId.test(ref.object.sha)
    )
        throw new Error('Не подтверждена основная ветка main');
    const rows: Activity[] = [];
    const seen = new Set<string>();
    let page: string | undefined = '';
    while (page !== undefined) {
        if (seen.has(page)) throw new Error('Повтор курсора истории main');
        seen.add(page);
        const { value, link } = await api.response(`activity?ref=refs%2Fheads%2Fmain&direction=desc&per_page=100${page}`);
        if (!Array.isArray(value)) throw new Error('Неполная история main');
        rows.push(...value);
        if (value.some(row => row.before === start)) break;
        page = cursor(link);
    }
    return historyPath(start, ref.object.sha, rows);
}

export async function latestStable(api: GitHub): Promise<string> {
    const latest = await api.request<Release>('releases/latest');
    if (latest.prerelease !== false || latest.draft !== false || !stableVersion.test(latest.tag_name))
        throw new Error('Нет подтверждённого стабильного выпуска с числовым тегом');
    const tag = await api.request<{ ref: string; object: { type: string; sha: string } }>(`git/ref/tags/${latest.tag_name}`);
    if (tag.ref !== `refs/tags/${latest.tag_name}` || !['commit', 'tag'].includes(tag.object.type) || !commitId.test(tag.object.sha))
        throw new Error('Не подтверждён стабильный тег');
    return latest.tag_name;
}

export async function confirmedUpdate(api: GitHub, event: MergeEvent, rows: Activity[]): Promise<Activity | undefined> {
    if (event.repository !== api.repository) throw new Error('Событие чужого репозитория');
    const update = rows.find(row => row.after === event.after);
    if (!update) throw new Error(`Не подтверждены границы обновления main для PR #${event.number}: ${event.after}`);
    if (update.activity_type === 'push') return;
    if ((await directOwner(api, update)) !== event.number) return;
    return update;
}

export function preparePlan(event: MergeEvent, before: string, previous: string, cwd = process.cwd()): StablePlan | undefined {
    const type = releaseType(event.labels);
    const version = nextVersion(previous, type);
    if (!version) return;
    releaseNotes(before, event.after, { cwd });
    const snapshot = releaseSnapshot(event.after, version, cwd);
    return { ...event, before, previous, version, snapshot };
}

export function checkPlan(plan: StablePlan, cwd = process.cwd()) {
    const proof = preparePlan(plan, plan.before, plan.previous, cwd);
    if (!proof || proof.version !== plan.version || proof.snapshot !== plan.snapshot)
        throw new Error('Не подтверждены версия и SHA снимка');
    const names = execFileSync('git', ['--no-replace-objects', 'ls-tree', '-d', '--name-only', `${plan.snapshot}:packages`], {
        cwd,
        encoding: 'utf8'
    })
        .split('\n')
        .filter(name => /^dsh-[a-z0-9-]+$/.test(name));
    return { names, notes: releaseNotes(plan.before, plan.snapshot, { cwd }) };
}
