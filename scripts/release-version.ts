import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import type { GitHub, Release } from './github-release.ts';

export type ReleaseType = 'patch' | 'minor' | 'major' | 'skip';

export interface Label {
    readonly name: string;
}

const versionCore = /(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)/;
export const stableVersion = new RegExp(`^${versionCore.source}$`);
const identifier = /(?:0|[1-9]\d*|[a-z0-9-]*[a-z-][a-z0-9-]*)/;
const suffix = String.raw`(?!pr-\d+$|pr\.\d+\.\d+\.\d+$|${versionCore.source}$)${identifier.source}(?:\.${identifier.source})*`;
export const previewPattern = new RegExp(`^${versionCore.source}-${suffix}$`);
const branch = new RegExp(`^(?:feature|bugfix)/(${suffix})$`);

export function previewTag(ref: string): string {
    const tag = branch.exec(ref.toLowerCase())?.[1];
    if (!tag || !/^(?:feature|bugfix)\//.test(ref) || tag.endsWith('.lock')) throw new Error(`Недопустимое имя ветки для выпуска: ${ref}`);
    return tag;
}

function labelNames(labels: readonly Label[]): string[] {
    if (!Array.isArray(labels) || labels.some(label => typeof label?.name !== 'string' || !label.name)) {
        throw new Error('Нет корректного снимка меток PR');
    }
    return labels.map(label => label.name);
}

export function labelDigest(labels: readonly Label[]): string {
    return createHash('sha256')
        .update(JSON.stringify(labelNames(labels).toSorted()))
        .digest('hex');
}

export function releaseType(labels: readonly Label[]): ReleaseType {
    const names = new Set(labelNames(labels));
    const choices = (['minor', 'major', 'skip'] as const).filter(type => names.has(`release:${type}`));
    if (choices.length > 1) throw new Error(`Конфликт меток PR: ${choices.map(type => `release:${type}`).join(', ')}`);
    return choices[0] ?? 'patch';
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

export function nextVersion(previous: string, type: ReleaseType): string | undefined {
    if (type === 'skip') return undefined;
    const [, major, minor, patch] = stableVersion.exec(previous) ?? [];
    if (!major || !minor || !patch) throw new Error(`Ожидается подтверждённый стабильный тег: ${previous}`);
    if (type === 'major') return `${BigInt(major) + 1n}.0.0`;
    if (type === 'minor') return `${major}.${BigInt(minor) + 1n}.0`;
    return `${major}.${minor}.${BigInt(patch) + 1n}`;
}

export function previewVersion(previous: string, labels: readonly Label[], ref: string): string {
    const base = nextVersion(previous, releaseType(labels));
    if (!base) throw new Error('Метка release:skip запрещает предварительный выпуск');
    return `${base}-${previewTag(ref)}`;
}

if (import.meta.main && process.argv[2] === 'latest') {
    const { GITHUB_REPOSITORY, GH_TOKEN, GITHUB_OUTPUT } = process.env;
    if (!GITHUB_REPOSITORY || !GH_TOKEN || !GITHUB_OUTPUT) throw new Error('Нет контекста выпуска');
    const { GitHub } = await import('./github-release.ts');
    const version = await latestStable(new GitHub(GITHUB_REPOSITORY, GH_TOKEN));
    appendFileSync(GITHUB_OUTPUT, `stable=${version}\npublish=true\n`);
} else if (import.meta.main) {
    const { GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
    if (!GITHUB_EVENT_PATH || !GITHUB_OUTPUT) throw new Error('Ожидается событие GitHub Actions');
    const event: { pull_request: { labels: Label[] } } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    const type = releaseType(event.pull_request?.labels);
    appendFileSync(GITHUB_OUTPUT, `type=${type}\nlabels=${labelDigest(event.pull_request.labels)}\n`);
    console.log(`Тип выпуска: ${type}`);
}
