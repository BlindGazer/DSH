import type { GitHub, Release } from './github-release.ts';
import { stableVersion } from './release-version.ts';
import { checkStableRelease } from './stable-draft.ts';

interface Tag {
    name: string;
    commit: { sha: string };
}

interface Ref {
    ref: string;
    object: { type: string; sha: string };
}

export async function verifyTarget(api: GitHub, version: string, after: string): Promise<boolean> {
    if (!stableVersion.test(version) || !/^[a-f0-9]{40}$/.test(after)) throw new Error('Неверный тег или SHA слияния');
    const rows = await api.request<Ref[]>(`git/matching-refs/tags/${version}`);
    const matches = rows.filter(row => row.ref === `refs/tags/${version}`);
    const [tag] = matches;
    if (!tag) return false;
    if (matches.length !== 1 || tag.object.type !== 'commit' || tag.object.sha !== after) throw new Error(`Чужой тег ${version}`);
    return true;
}

// Сопоставляем оба списка до расчёта следующей версии: у черновика ещё может не быть тега,
// а у опубликованного выпуска GitHub может игнорировать target_commitish в пользу тега.
export async function releaseState(api: GitHub, after: string, notes: string, latest: string) {
    const tags = (await api.list<Tag>('tags')).filter(tag => stableVersion.test(tag.name));
    const releases = (await api.list<Release>('releases')).filter(release => stableVersion.test(release.tag_name));
    const current = tags.filter(tag => tag.name === latest);
    const latestSha = current[0]?.commit.sha;
    if (current.length !== 1 || !latestSha || !/^[a-f0-9]{40}$/.test(latestSha)) throw new Error(`Нет однозначного тега ${latest}`);
    const owned = tags.filter(tag => tag.commit.sha === after);
    const matching = releases.filter(release => release.target_commitish === after || owned.some(tag => tag.name === release.tag_name));
    if (owned.length > 1 || matching.length > 1) throw new Error(`Несколько версий одного слияния ${after}`);
    const [release] = matching;
    if (release) {
        checkStableRelease(release, release.tag_name, notes);
        if (release.draft && release.target_commitish !== after) throw new Error('Чужой черновик');
        if (owned[0]?.name !== release.tag_name && (owned.length || !release.draft)) throw new Error('Нет тега выпуска на слиянии');
        if ((await verifyTarget(api, release.tag_name, after)) !== Boolean(owned.length)) throw new Error('Список тегов изменился');
    }
    return { latestSha, release, releases, tag: owned[0]?.name };
}
