import type { GitHub } from './github-release.ts';

export interface Activity {
    id: number;
    ref: string;
    before: string;
    after: string;
    activity_type: string;
}

function fullSha(value: string): boolean {
    return typeof value === 'string' && /^(?!0{40}$)[a-f0-9]{40}$/.test(value);
}

function checkUpdate(row: Activity): void {
    if (
        row.ref !== 'refs/heads/main' ||
        !Number.isSafeInteger(row.id) ||
        row.id < 1 ||
        !fullSha(row.before) ||
        !fullSha(row.after) ||
        row.before === row.after ||
        (row.activity_type !== 'push' && row.activity_type !== 'pr_merge')
    )
        throw new Error(`Не подтверждено обновление main ${row.before}..${row.after} (${row.activity_type})`);
}

// REST может включать предысторию до start. Внутри диапазона у каждого SHA
// должны быть единственные вход и выход, а у текущей вершины выхода ещё нет.
export function historyPath(start: string, tip: string, rows: readonly Activity[]): Activity[] {
    if (!fullSha(start) || !fullSha(tip)) throw new Error('Ожидались полные SHA границ истории main');
    if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error(`Повтор записи истории main ${start}..${tip}`);
    const incoming = Map.groupBy(rows, row => row.after);
    const outgoing = Map.groupBy(rows, row => row.before);
    const prefix = incoming.get(start) ?? [];
    if (prefix.length > 1 || outgoing.has(tip)) throw new Error(`Неоднозначные границы истории main ${start}..${tip}`);
    if (prefix[0] && prefix[0].activity_type !== 'branch_creation') checkUpdate(prefix[0]);

    const path: Activity[] = [];
    const seen = new Set<string>([start]);
    let current = start;
    while (current !== tip) {
        const choices = outgoing.get(current);
        const row = choices?.[0];
        if (!row) throw new Error(`Разрыв истории main ${current}..${tip}`);
        checkUpdate(row);
        if (choices.length !== 1 || incoming.get(row.after)?.length !== 1 || seen.has(row.after))
            throw new Error(`Неоднозначный переход или цикл main ${current}..${row.after}`);
        path.push(row);
        current = row.after;
        seen.add(current);
    }
    return path;
}

interface Pull {
    number: number;
    state: string;
    merged?: boolean;
    merged_at: string | null;
    merge_commit_sha?: string | null;
    head: { sha: string; ref: string; repo: { full_name: string } | null };
    base: { ref: string; sha: string; repo: { full_name: string } };
}

function matches(pr: Pull, repository: string, after: string): boolean {
    return (
        Number.isSafeInteger(pr.number) &&
        pr.number > 0 &&
        pr.state === 'closed' &&
        (pr.merged === undefined || pr.merged === true) &&
        typeof pr.merged_at === 'string' &&
        Number.isFinite(Date.parse(pr.merged_at)) &&
        (pr.merge_commit_sha === undefined || pr.merge_commit_sha === after) &&
        pr.base?.ref === 'main' &&
        pr.base.repo?.full_name === repository &&
        fullSha(pr.base.sha) &&
        fullSha(pr.head?.sha) &&
        typeof pr.head.ref === 'string' &&
        !!pr.head.ref &&
        !!pr.head.repo?.full_name
    );
}

export async function directOwner(api: GitHub, activity: Activity): Promise<Pull | undefined> {
    checkUpdate(activity);
    if (activity.activity_type === 'push') return undefined;

    // Только для default branch GitHub описывает этот ответ как PR, внёсший коммит.
    // Нужен ровно один результат; уже второй на первой странице исключает выбор.
    const { before, after } = activity;
    const list = await api.request<Pull[]>(`commits/${after}/pulls?per_page=2`);
    const owner = Array.isArray(list) && list.length === 1 ? list[0] : undefined;
    if (!owner || !matches(owner, api.repository, after)) throw new Error(`Не доказан единственный PR для main ${before}..${after}`);

    // Граница до слияния берётся из activity, а не из текущего base.sha PR.
    const pr = await api.request<Pull>(`pulls/${owner.number}`);
    if (
        !pr ||
        !matches(pr, api.repository, after) ||
        pr.number !== owner.number ||
        pr.merged !== true ||
        pr.merge_commit_sha !== after ||
        pr.merged_at !== owner.merged_at ||
        pr.head.sha !== owner.head.sha ||
        pr.head.ref !== owner.head.ref ||
        pr.head.repo?.full_name !== owner.head.repo?.full_name
    )
        throw new Error(`PR #${owner.number} не подтверждает слияние в main ${before}..${after}`);
    return pr;
}
