import { execFileSync } from 'node:child_process';
import { checkWorkflowAccess, type GitHub } from './github-release.ts';
import { selectChanges } from './pr-changes.ts';
import { type Activity, directOwner, historyPath } from './release-history.ts';
import { releaseNotes } from './release-notes.ts';
import { report } from './release-summary.ts';
import { type Label, latestStable, nextVersion, releaseType } from './release-version.ts';
import { releaseState, verifyTarget } from './stable-tag.ts';

export interface MergeEvent {
    repository: string;
    number: number;
    labels: Label[];
    after: string;
}

export interface StablePlan extends MergeEvent {
    tools: string;
    latest: string;
    version: string;
    published: boolean;
    notes: string;
    id?: number;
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

const commitId = /^(?!0{40}$)[0-9a-f]{40}$/;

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
    releaseType(pr.labels);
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

export async function checkMain(api: GitHub, tools: string) {
    const ref = await api.request<{ ref: string; object: { sha: string; type: string } }>('git/ref/heads/main');
    if (!commitId.test(tools) || ref.ref !== 'refs/heads/main' || ref.object.type !== 'commit' || ref.object.sha !== tools)
        throw new Error('Изменилась main. Повторите все задания выпуска');
}

export async function mainHistory(api: GitHub, tools: string, after: string, start?: string): Promise<Activity[]> {
    if (!commitId.test(after)) throw new Error('Не определено слияние в main');
    const rows: Activity[] = [];
    const seen = new Set<string>();
    let page: string | undefined = '';
    while (page !== undefined) {
        if (seen.has(page)) throw new Error('Повтор курсора истории main');
        seen.add(page);
        const { value, link } = await api.response(`activity?ref=refs%2Fheads%2Fmain&direction=desc&per_page=100${page}`);
        if (!Array.isArray(value)) throw new Error('Неполная история main');
        rows.push(...value);
        const first = start ?? rows.find(row => row.after === after)?.before;
        if (first && rows.some(row => row.before === first)) return historyPath(first, tools, rows);
        page = cursor(link);
    }
    throw new Error(`Не подтверждена история main для ${after}`);
}

interface PullEvent {
    id: number;
    event: string;
    commit_id?: string | null;
    label?: Label;
}

// Изменение меток уже закрытого PR не должно менять очередь. Снимок этого запуска есть только в его событии.
async function skippedAtMerge(api: GitHub, number: number, after: string) {
    const events = await api.list<PullEvent>(`issues/${number}/events`);
    const merges = events.filter(item => item.event === 'merged');
    const merge = merges[0];
    if (
        !merge ||
        merges.length !== 1 ||
        merge.commit_id !== after ||
        new Set(events.map(item => item.id)).size !== events.length ||
        events.some(item => !Number.isSafeInteger(item.id) || item.id <= 0)
    )
        throw new Error(`Не подтверждена история меток PR #${number}`);
    const labels = new Set<string>();
    for (const item of events.toSorted((a, b) => a.id - b.id)) {
        if (item.id === merge.id) break;
        if (item.event !== 'labeled' && item.event !== 'unlabeled') continue;
        const name = item.label?.name;
        if (!name) throw new Error(`Не подтверждена метка PR #${number}`);
        if (item.event === 'labeled') labels.add(name);
        else labels.delete(name);
    }
    return releaseType([...labels].map(name => ({ name }))) === 'skip';
}

async function checkOrder(api: GitHub, tools: string, merge: Activity, latestSha: string, cwd: string) {
    if (latestSha === merge.before) return;
    const path = await mainHistory(api, tools, merge.after, latestSha);
    for (const row of path) {
        if (row.after === merge.after && row.before === merge.before) return;
        if (row.activity_type === 'push') continue;
        // Не пытаемся выпускать старые PR до внедрения этого обработчика. Исторический код не исполняется.
        const enabled = execFileSync('git', ['--no-replace-objects', 'ls-tree', row.before, '--', 'scripts/pr-changes.ts'], { cwd });
        if (!enabled.length || !selectChanges(row.before, row.after, cwd).project) continue;
        const number = await directOwner(api, row);
        if (!number) throw new Error('Не подтверждено предыдущее слияние');
        if (!(await skippedAtMerge(api, number, row.after))) throw new Error(`Сначала повторите выпуск PR #${number}`);
    }
    throw new Error('Последний выпуск не предшествует слиянию');
}

export async function planStable(
    api: GitHub,
    event: MergeEvent,
    tools: string,
    cwd = process.cwd(),
    stage: 'plan' | 'publish' = 'publish'
): Promise<StablePlan | undefined> {
    if (event.repository !== api.repository) throw new Error('Чужой репозиторий');
    const type = releaseType(event.labels);
    await checkMain(api, tools);
    const [merge] = await mainHistory(api, tools, event.after);
    if (!merge || merge.after !== event.after) throw new Error('Нет результата слияния в main');
    if ((await directOwner(api, merge)) !== event.number) {
        report('Выпуск пропущен: прямой push или косвенное закрытие PR.');
        return;
    }
    const { before, after } = merge;
    const changes = selectChanges(before, after, cwd);
    if (type === 'skip' || !changes.project) {
        report(
            type === 'skip' ? 'Сборка и выпуск пропущены: при слиянии была метка `release:skip`.' : `Выпуск пропущен. ${changes.reason}`
        );
        return;
    }
    if (changes.tooling) throw new Error('Изменения средств выпуска должны идти отдельным PR с release:skip');
    const notes = releaseNotes(before, after, { cwd });
    const latest = await latestStable(api);
    const { latestSha, release, releases, tag } = await releaseState(api, after, notes, latest);
    if (release && !release.draft) {
        if (release.tag_name !== latest)
            execFileSync('git', ['--no-replace-objects', 'merge-base', '--is-ancestor', after, latestSha], { cwd });
        return { ...event, tools, notes, latest, version: release.tag_name, id: release.id, published: true };
    }
    checkWorkflowAccess(tools, after, cwd);
    await checkOrder(api, tools, merge, latestSha, cwd);
    const version = nextVersion(latest, type);
    if (!version || (release && release.tag_name !== version) || releases.some(item => item.tag_name === version && item !== release))
        throw new Error(`Занята или не подтверждена следующая версия после ${latest}`);
    // Только перед записью у токена гарантированно есть доступ ко всем черновикам.
    const tagged = await verifyTarget(api, version, after);
    if (tagged !== (tag === version) || (tag && tag !== version) || (tagged && !release && stage === 'publish'))
        throw new Error(`Занят или изменился тег ${version}`);
    return { ...event, tools, latest, notes, version, published: false, ...(release && { id: release.id }) };
}
