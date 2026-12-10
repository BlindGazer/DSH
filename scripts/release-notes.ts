import { spawnSync } from 'node:child_process';

const path = 'docs/current-release.md';

export function releaseNotes(commit: string, cwd = process.cwd()): string {
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Expected an exact commit SHA for release notes');
    const result = spawnSync('git', ['show', `${commit}:${path}`], { cwd, encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Cannot read ${path} from ${commit}: ${result.stderr.trim()}`);

    const text = result.stdout.trimEnd();
    const lines = text.split(/\r?\n/);
    for (const heading of ['## Русский', '## English']) {
        const start = lines.findIndex(line => line.trimEnd() === heading);
        if (start < 0) throw new Error(`${path}: missing ${heading}`);
        const end = lines.findIndex((line, index) => index > start && /^#{1,2}[ \t]+/.test(line));
        if (!lines.slice(start + 1, end < 0 ? undefined : end).some(line => /^[-*+][ \t]+\S/.test(line))) {
            throw new Error(`${path}: missing a non-empty list item under ${heading}`);
        }
    }
    return `${text}\n`;
}
