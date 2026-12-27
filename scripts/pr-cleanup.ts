import { GitHub, type Release } from './github-release.ts';
import type { Pull } from './pr-description.ts';
import { previewRef, removePreview } from './preview-state.ts';
import { report, runStep } from './release-summary.ts';
import { previewTag } from './release-version.ts';
import { checkMain } from './stable-release.ts';

interface CleanupPull extends Pull {
    merged: boolean;
    merged_at?: string | null;
}

const commit = /^(?!0{40}$)[a-f0-9]{40}$/;

function branchTag(ref: string) {
    try {
        return previewTag(ref);
    } catch {
        return undefined;
    }
}

function matches(api: GitHub, pr: CleanupPull, number: number, tag: string, merge?: string) {
    return (
        pr.number === number &&
        pr.state === 'closed' &&
        pr.head.repo?.full_name === api.repository &&
        pr.base.repo.full_name === api.repository &&
        pr.base.ref === 'main' &&
        commit.test(pr.base.sha) &&
        commit.test(pr.head.sha) &&
        branchTag(pr.head.ref) === tag &&
        (merge ? pr.merged === true && pr.merge_commit_sha === merge : pr.merged === false && !pr.merged_at)
    );
}

function checkAgain(api: GitHub, expected: CleanupPull, tag: string, guard: () => Promise<void>, merge?: string) {
    return async () => {
        await guard();
        const current = await api.request<CleanupPull>(`pulls/${expected.number}`);
        return (
            matches(api, current, expected.number, tag, merge) &&
            current.head.ref === expected.head.ref &&
            current.head.sha === expected.head.sha &&
            current.base.sha === expected.base.sha
        );
    };
}

// Только издатель после сверки стабильного выпуска знает, какое слияние можно очистить.
export async function cleanup(api: GitHub, number: number, confirmedMergeSha: string, tools: string) {
    if (!Number.isSafeInteger(number) || number < 1 || !commit.test(confirmedMergeSha)) throw new Error('Нет подтверждённого слияния');
    report(`Сверяем запрос #${number} со слиянием \`${confirmedMergeSha.slice(0, 12)}\` после проверки стабильного выпуска.`);
    const current = await api.request<CleanupPull>(`pulls/${number}`);
    const tag = branchTag(current.head.ref);
    if (!tag || !matches(api, current, number, tag, confirmedMergeSha))
        return report('Очистка пропущена: не подтверждены исходная ветка или слияние в main.');
    await removePreview(
        api,
        number,
        checkAgain(api, current, tag, () => checkMain(api, tools), confirmedMergeSha),
        tag
    );
}

// Отдельный обход тегов нужен после сбоя между удалением выпуска и удалением его тега.
export async function sweep(api: GitHub, guard: () => Promise<void>) {
    await guard();
    report('Ищем предварительные выпуски запросов, закрытых без слияния. Слитые запросы не затрагиваем.');
    const releases = await api.list<Release>('releases');
    const tags = await api.list<{ name: string }>('tags');
    const names = new Set(tags.map(tag => tag.name));
    if (tags.length !== names.size || tags.some(tag => !tag.name)) throw new Error('Не подтверждён список тегов');
    for (const release of releases) {
        const tag = release.tag_name;
        if (
            release.prerelease &&
            release.draft &&
            !names.has(tag) &&
            tag &&
            branchTag(`feature/${tag}`) === tag &&
            Number.isSafeInteger(release.id)
        )
            report(`Черновик ${release.id} без тега \`${tag}\` оставлен владельцу для ручной проверки.`);
    }
    let candidates = 0;
    for (const tag of names) {
        if (branchTag(`feature/${tag}`) !== tag) continue;
        const found = releases.filter(release => release.tag_name === tag);
        const [release] = found;
        if (found.length > 1 || (release && release.prerelease !== true)) continue;
        const ref = await previewRef(api, tag);
        if (!ref?.oid || !ref.number) continue;
        const current = await api.request<CleanupPull>(`pulls/${ref.number}`);
        if (!matches(api, current, ref.number, tag)) continue;
        candidates++;
        await removePreview(api, ref.number, checkAgain(api, current, tag, guard), tag, { oid: ref.oid, id: release?.id });
    }
    if (!candidates) report('Нет подтверждённых кандидатов на отложенную очистку.');
}

export function stableSweep(api: GitHub, tools: string) {
    return sweep(api, () => checkMain(api, tools));
}

async function main() {
    const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GH_TOKEN, TOOLS } = process.env;
    if (process.argv[2] !== 'sweep' || GITHUB_EVENT_NAME !== 'pull_request_target' || !GITHUB_REPOSITORY || !GH_TOKEN || !TOOLS)
        throw new Error('Нет доверенного контекста отложенной очистки');
    await stableSweep(new GitHub(GITHUB_REPOSITORY, GH_TOKEN), TOOLS);
}

if (import.meta.main) await runStep(main, 'Отложенная очистка не завершена.');
