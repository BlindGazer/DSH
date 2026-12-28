import { execFileSync } from 'node:child_process';
import { checkWorkflowAccess, type GitHub, type Release } from './github-release.ts';
import { selectChanges } from './pr-changes.ts';
import { type Activity, directOwner, historyPath } from './release-history.ts';
import { sourceVersion } from './release-manifests.ts';
import { currentNotes, releaseNotes } from './release-notes.ts';
import { report } from './release-summary.ts';
import {
    canPublish,
    checkReleaseVersion,
    compareVersions,
    eligibleBranch,
    type Label,
    latestStable,
    releaseType
} from './release-version.ts';
import { type Boundary, releaseState, stableCatalog, verifyTarget } from './stable-tag.ts';

export interface MergeEvent {
    repository: string;
    number: number;
    labels: Label[];
    after: string;
    ref: string;
    head: string;
}

export interface StablePlan extends MergeEvent {
    tools: string;
    latest: string;
    previous: Boundary;
    version: string;
    published: boolean;
    notes: string;
    id?: number;
    release?: Release;
}

interface Closed {
    action?: string;
    repository?: { full_name: string; default_branch: string };
    number?: number;
    pull_request?: {
        number: number;
        state: string;
        merged: boolean;
        head: { ref: string; sha: string; repo: { full_name: string } | null };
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
        !pr.head?.ref ||
        !commitId.test(pr.head.sha) ||
        !pr.merge_commit_sha ||
        !commitId.test(pr.merge_commit_sha)
    ) {
        throw new Error('Не подтверждены репозиторий, PR и результат слияния');
    }
    if (!canPublish(pr.head.ref, pr.head.repo?.full_name === repository, true, pr.labels)) return;
    return { repository, number: pr.number, after: pr.merge_commit_sha, labels: pr.labels, ref: pr.head.ref, head: pr.head.sha };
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
    let skipped = false;
    for (const item of events.toSorted((a, b) => a.id - b.id)) {
        if (item.id === merge.id) break;
        if (item.event !== 'labeled' && item.event !== 'unlabeled') continue;
        const name = item.label?.name;
        if (!name) throw new Error(`Не подтверждена метка PR #${number}`);
        if (releaseType([{ name }]) !== 'skip') continue;
        if (skipped === (item.event === 'labeled')) throw new Error(`Неполная история меток PR #${number}`);
        skipped = item.event === 'labeled';
    }
    return skipped;
}

function activeAt(sha: string, cwd: string) {
    const path = execFileSync('git', ['--no-replace-objects', 'ls-tree', sha, '--', 'scripts/pr-context.ts'], { cwd, encoding: 'utf8' });
    if (path && !/^100(?:644|755) blob /.test(path)) throw new Error('Не подтверждена версия средств выпуска');
    if (path) return true;
    const prior = execFileSync('git', ['--no-replace-objects', 'rev-list', '--first-parent', '-1', sha, '--', 'scripts/pr-context.ts'], {
        cwd
    });
    if (prior.length) throw new Error('Нельзя считать выпуск историческим после удаления средств выпуска');
    return false;
}

async function historyOwner(api: GitHub, row: Activity, cwd: string) {
    if (row.activity_type === 'push' || !activeAt(row.before, cwd) || !selectChanges(row.before, row.after, cwd).project) return;
    const owner = await directOwner(api, row);
    if (!owner) throw new Error('Не подтверждено предыдущее слияние');
    if (
        !eligibleBranch(owner.head.ref) ||
        owner.head.repo?.full_name !== api.repository ||
        (await skippedAtMerge(api, owner.number, row.after))
    )
        return;
    return owner;
}

// Передавать дальше можно только изменения, для которых выпуск действительно не полагался.
async function checkOrder(api: GitHub, tools: string, after: string, previous: Boundary, cwd: string) {
    const path = await mainHistory(api, tools, after, previous.sha);
    for (const row of path) {
        if (row.after === after) return row;
        // Сравнение только двух концов диапазона не обнаружит исчезновение отложенной заметки.
        releaseNotes(row.before, row.after, { cwd, skip: true });
        const owner = await historyOwner(api, row, cwd);
        if (owner && compareVersions(sourceVersion(row.after, cwd), previous.version) !== 0)
            throw new Error(`Сначала повторите выпуск PR #${owner.number}`);
    }
    throw new Error('Последний выпуск не предшествует слиянию');
}

type Catalog = Awaited<ReturnType<typeof stableCatalog>>;

async function confirmBoundary(api: GitHub, tools: string, cwd: string, catalog: Catalog, boundary: Boundary) {
    const { sha, version, id } = boundary;
    if (!(await verifyTarget(api, version, sha))) throw new Error(`Нет тега ${version}`);
    if (!activeAt(sha, cwd)) {
        // Историческая граница подтверждается выпуском и тегом в main, без требований к старому формату архивов.
        if (sha !== tools) await mainHistory(api, tools, tools, sha);
        return;
    }
    const previous = catalog.preceding(sha);
    if (!(await verifyTarget(api, previous.version, previous.sha))) throw new Error('Не подтверждён тег предыдущего выпуска');
    const row = await checkOrder(api, tools, sha, previous, cwd);
    const owner = await historyOwner(api, row, cwd);
    if (!owner || sourceVersion(sha, cwd) !== version) throw new Error(`Не подтверждено слияние выпуска ${version}`);
    currentNotes(row.before, sha, { cwd, previous: previous.sha });
    const release = catalog.releases.find(item => item.id === id);
    if (!release) throw new Error(`Нет выпуска ${version}`);
    const { confirmStable } = await import('./stable-confirm.ts');
    await confirmStable(api, { tools, after: sha, version }, release, cwd);
}

export async function confirmedStable(api: GitHub, tools: string, cwd: string) {
    await checkMain(api, tools);
    const catalog = await stableCatalog(api, tools, cwd);
    await confirmBoundary(api, tools, cwd, catalog, catalog.current);
    const { version, sha } = catalog.current;
    if ((await latestStable(api)) !== version) throw new Error('Последний стабильный выпуск изменился');
    await checkMain(api, tools);
    return { version, sha };
}

export async function selectStable(api: GitHub, event: MergeEvent, tools: string, cwd: string) {
    if (event.repository !== api.repository) throw new Error('Чужой репозиторий');
    await checkMain(api, tools);
    const [merge] = await mainHistory(api, tools, event.after);
    if (!merge || merge.after !== event.after) throw new Error('Нет результата слияния в main');
    const owner = await directOwner(api, merge);
    if (!owner || owner.number !== event.number) {
        report('Выпуск пропущен: прямой push или косвенное закрытие PR.');
        return;
    }
    if (owner.head.ref !== event.ref || owner.head.sha !== event.head) throw new Error('Изменился источник слияния');
    const { before, after } = merge;
    const changes = selectChanges(before, after, cwd);
    if (changes.project && changes.tooling) throw new Error('Изменения средств выпуска должны идти отдельным PR');
    if (!canPublish(event.ref, owner.head.repo?.full_name === api.repository, changes.project, event.labels)) {
        currentNotes(before, after, { cwd, skip: true });
        const reason =
            releaseType(event.labels) === 'skip'
                ? 'при слиянии была метка `release:skip`.'
                : changes.project
                  ? 'неподходящий источник.'
                  : changes.reason;
        report(`Выпуск пропущен: ${reason}`);
        return;
    }
    return merge;
}

export async function planStable(
    api: GitHub,
    event: MergeEvent,
    tools: string,
    cwd = process.cwd(),
    stage: 'plan' | 'publish' = 'publish'
): Promise<StablePlan | undefined> {
    const merge = await selectStable(api, event, tools, cwd);
    if (!merge) return;
    const { before, after } = merge;
    const version = sourceVersion(after, cwd);
    const catalog = await stableCatalog(api, tools, cwd);
    const previous = catalog.preceding(after);
    await confirmBoundary(api, tools, cwd, catalog, previous);
    const row = await checkOrder(api, tools, after, previous, cwd);
    if (row.before !== before || row.id !== merge.id) throw new Error('Изменилась история слияния');
    currentNotes(before, after, { cwd, previous: previous.sha });
    const latest = catalog.current.version;
    if (!checkReleaseVersion(version, previous.version)) {
        report(`Версия \`${version}\` не изменилась. Стабильная публикация пропущена, предварительный выпуск сохранён.`);
        return;
    }
    const notes = releaseNotes(previous.sha, after, { cwd });
    const { release, tag } = await releaseState(api, after, notes, catalog);
    if ((release && release.tag_name !== version) || catalog.releases.some(item => item.tag_name === version && item !== release))
        throw new Error(`Занята или не подтверждена версия ${version}`);
    const plan = { ...event, tools, latest, previous, notes, version, ...(release && { id: release.id }) };
    if (release && !release.draft) return { ...plan, published: true, release };
    if (previous.version !== latest) throw new Error('Слияние предшествует новому выпуску, запись запрещена');
    checkWorkflowAccess(tools, after, cwd);
    // Только перед записью у токена гарантированно есть доступ ко всем черновикам.
    const tagged = await verifyTarget(api, version, after);
    if (tagged !== (tag === version) || (tag && tag !== version) || (tagged && !release && stage === 'publish'))
        throw new Error(`Занят или изменился тег ${version}`);
    return { ...plan, published: false };
}
