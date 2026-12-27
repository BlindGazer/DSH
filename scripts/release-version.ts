import type { GitHub, Release } from './github-release.ts';

export interface Label {
    readonly name: string;
}

const versionCore = /(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)/;
export const stableVersion = new RegExp(`^${versionCore.source}$`);
const identifier = /(?:0|[1-9]\d*|[a-z0-9-]*[a-z-][a-z0-9-]*)/;
const suffix = String.raw`(?!pr-\d+$|pr\.\d+\.\d+\.\d+$|${versionCore.source}$)${identifier.source}(?:\.${identifier.source})*`;
export const previewPattern = new RegExp(`^${versionCore.source}-${suffix}$`);
const tagPattern = new RegExp(`^${suffix}$`);

export function eligibleBranch(ref: string): boolean {
    return /^(?:feature|bugfix)\/.+/.test(ref);
}

export function previewTag(ref: string): string {
    const tag = ref.slice(ref.indexOf('/') + 1).toLowerCase();
    if (!eligibleBranch(ref) || !tagPattern.test(tag) || tag.endsWith('.lock')) throw new Error('Недопустимое имя ветки для выпуска');
    return tag;
}

export function releaseType(labels: readonly Label[]): 'publish' | 'skip' {
    if (!Array.isArray(labels) || labels.some(label => typeof label?.name !== 'string' || !label.name)) {
        throw new Error('Нет корректного снимка меток запроса');
    }
    // Имена меток в GitHub, в том числе в contains(), не различают регистр.
    return labels.some(label => label.name.toLowerCase() === 'release:skip') ? 'skip' : 'publish';
}

export function canPublish(ref: string, internal: boolean, project: boolean, labels: readonly Label[]): boolean {
    return releaseType(labels) === 'publish' && internal && project && eligibleBranch(ref);
}

export async function latestStable(api: GitHub): Promise<string> {
    const latest = await api.request<Release>('releases/latest');
    if (latest.prerelease !== false || latest.draft !== false || !stableVersion.test(latest.tag_name))
        throw new Error('Нет подтверждённого стабильного выпуска с числовым тегом');
    const tag = await api.request<{ ref: string; object: { type: string; sha: string } }>(`git/ref/tags/${latest.tag_name}`);
    if (
        tag.ref !== `refs/tags/${latest.tag_name}` ||
        !['commit', 'tag'].includes(tag.object.type) ||
        !/^(?!0{40}$)[a-f0-9]{40}$/.test(tag.object.sha)
    )
        throw new Error('Не подтверждён стабильный тег');
    return latest.tag_name;
}

export function compareVersions(a: string, b: string): number {
    if (!stableVersion.test(a) || !stableVersion.test(b)) throw new Error('Ожидаются стабильные версии major.minor.patch');
    const left = a.split('.');
    const right = b.split('.');
    for (const [i, part] of left.entries()) {
        const other = right[i] ?? '';
        if (part !== other) return part.length === other.length ? (part < other ? -1 : 1) : Math.sign(part.length - other.length);
    }
    return 0;
}

export function checkReleaseVersion(source: string, previous: string): boolean {
    const order = compareVersions(source, previous);
    if (order < 0) throw new Error(`Версия исходников ${source} ниже последней стабильной ${previous}`);
    if (order === 0) console.log(`::warning::Версия ${source} не изменилась. Стабильного выпуска не будет.`);
    return order > 0;
}

export function previewVersion(source: string, labels: readonly Label[], ref: string): string {
    if (releaseType(labels) === 'skip') throw new Error('Метка release:skip запрещает предварительный выпуск');
    if (!stableVersion.test(source)) throw new Error('Ожидается стабильная версия исходников');
    return `${source}-${previewTag(ref)}`;
}
