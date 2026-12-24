import { appendFileSync, readFileSync } from 'node:fs';

export type ReleaseType = 'patch' | 'minor' | 'major' | 'skip';

export interface Label {
    readonly name: string;
}

export const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function releaseType(labels: readonly Label[]): ReleaseType {
    if (!Array.isArray(labels) || labels.some(label => typeof label?.name !== 'string' || !label.name)) {
        throw new Error('Нет корректного снимка меток PR');
    }
    const names = new Set(labels.map(label => label.name));
    const choices = (['minor', 'major', 'skip'] as const).filter(type => names.has(`release:${type}`));
    if (choices.length > 1) throw new Error(`Конфликт меток PR: ${choices.map(type => `release:${type}`).join(', ')}`);
    return choices[0] ?? 'patch';
}

export function nextVersion(previous: string, type: ReleaseType): string | undefined {
    if (type === 'skip') return undefined;
    const [, major, minor, patch] = stableVersion.exec(previous) ?? [];
    if (!major || !minor || !patch) throw new Error(`Ожидается подтверждённый стабильный тег: ${previous}`);
    if (type === 'major') return `${BigInt(major) + 1n}.0.0`;
    if (type === 'minor') return `${major}.${BigInt(minor) + 1n}.0`;
    return `${major}.${minor}.${BigInt(patch) + 1n}`;
}

if (import.meta.main) {
    const { GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
    if (!GITHUB_EVENT_PATH || !GITHUB_OUTPUT) throw new Error('Ожидается событие GitHub Actions');
    const event: { pull_request: { labels: Label[] } } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    const type = releaseType(event.pull_request?.labels);
    appendFileSync(GITHUB_OUTPUT, `type=${type}\n`);
    console.log(`Тип выпуска: ${type}`);
}
