import { execFileSync } from 'node:child_process';
import type { GitHub, Release } from './github-release.ts';
import { compareVersions, latestStable, stableVersion } from './release-version.ts';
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

export interface Boundary {
    version: string;
    sha: string;
    id: number;
}

// Даты публикации и target_commitish не определяют порядок слияний. Границы
// берём из первой родительской цепочки и отдельно сверяем с обновлениями main.
export async function stableCatalog(api: GitHub, tools: string, cwd: string) {
    const latest = await latestStable(api);
    const tags = (await api.list<Tag>('tags')).filter(tag => stableVersion.test(tag.name));
    const releases = (await api.list<Release>('releases')).filter(release => stableVersion.test(release.tag_name));
    const chain = execFileSync('git', ['--no-replace-objects', 'rev-list', '--first-parent', tools], {
        cwd,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
    })
        .trim()
        .split('\n');
    const order = new Map(chain.map((sha, index) => [sha, index]));
    function position(sha: string) {
        const index = order.get(sha);
        if (index === undefined) throw new Error(`Не подтверждена граница выпуска в main: ${sha}`);
        return index;
    }
    const published: Boundary[] = [];
    for (const release of releases) {
        if (typeof release.draft !== 'boolean' || typeof release.prerelease !== 'boolean') throw new Error('Не подтверждён статус выпуска');
        if (release.draft || release.prerelease) continue;
        const version = release.tag_name;
        const matching = tags.filter(tag => tag.name === version);
        const sha = matching[0]?.commit.sha;
        if (matching.length !== 1 || !sha || !Number.isSafeInteger(release.id) || release.id <= 0)
            throw new Error(`Нет однозначного выпуска и тега ${version}`);
        if (releases.filter(item => item.tag_name === version).length !== 1) throw new Error(`Несколько выпусков для ${version}`);
        published.push({ version, sha, id: release.id });
    }
    published.sort((a, b) => position(a.sha) - position(b.sha));
    const current = published[0];
    if (!current || current.version !== latest || !order.has(current.sha))
        throw new Error(`Не подтверждён последний выпуск ${latest} в main`);
    for (const [index, release] of published.entries()) {
        const older = published[index + 1];
        if (older && (older.sha === release.sha || compareVersions(release.version, older.version) <= 0))
            throw new Error('Не подтверждён порядок стабильных выпусков в main');
    }
    function preceding(after: string) {
        const target = position(after);
        const previous = published.find(item => position(item.sha) > target);
        if (!previous) throw new Error('Не определён предыдущий стабильный выпуск');
        return previous;
    }
    return { current, preceding, releases, tags };
}

// Черновик может ещё не иметь тега. У опубликованного выпуска сверяем саму ссылку.
export async function releaseState(api: GitHub, after: string, notes: string, catalog: Awaited<ReturnType<typeof stableCatalog>>) {
    const { tags, releases } = catalog;
    const owned = tags.filter(tag => tag.commit.sha === after);
    const matching = releases.filter(
        release => (release.draft && release.target_commitish === after) || owned.some(tag => tag.name === release.tag_name)
    );
    if (owned.length > 1 || matching.length > 1) throw new Error(`Несколько версий одного слияния ${after}`);
    const [release] = matching;
    if (release) {
        checkStableRelease(release, release.tag_name, notes);
        if (release.draft && release.target_commitish !== after) throw new Error('Чужой черновик');
        if (owned[0]?.name !== release.tag_name && (owned.length || !release.draft)) throw new Error('Нет тега выпуска на слиянии');
        if ((await verifyTarget(api, release.tag_name, after)) !== Boolean(owned.length)) throw new Error('Список тегов изменился');
    }
    return { release, tag: owned[0]?.name };
}
