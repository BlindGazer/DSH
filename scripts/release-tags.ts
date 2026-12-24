import { execFileSync, spawnSync } from 'node:child_process';
import { configureScriptEnvironment } from './temporary.ts';

const version =
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-z-][a-z0-9-]*)(?:\.(?:0|[1-9]\d*|\d*[a-z-][a-z0-9-]*))*)?(?:\+[a-z0-9-]+(?:\.[a-z0-9-]+)*)?$/i;

function github(...args: string[]): string {
    return execFileSync('gh', ['api', ...args], { encoding: 'utf8' }).trim();
}

interface Release {
    readonly id: number;
    readonly prerelease: boolean;
    readonly body: string | null;
}

function releaseByTag(tag: string): Release | undefined {
    const response = spawnSync('gh', ['api', `repos/{owner}/{repo}/releases/tags/${encodeURIComponent(tag)}`], { encoding: 'utf8' });
    if (response.status === 0) return JSON.parse(response.stdout);
    if (!/\(HTTP 404\)/.test(response.stderr ?? '')) {
        throw new Error(response.stderr || response.error?.message || 'Не удалось проверить выпуск на GitHub');
    }
    // Черновики могут отсутствовать в запросе по тегу, но доступны владельцу токена в списке.
    const rows = github('repos/{owner}/{repo}/releases', '--paginate', '--jq', `.[] | select(.tag_name == ${JSON.stringify(tag)}) | @json`);
    return rows ? JSON.parse(rows) : undefined;
}

function tagPath(name: string): string {
    return `tags/${name.split('/').map(encodeURIComponent).join('/')}`;
}

function ownedPreviewTags(stem: string, owner: string): string[] {
    const rows = github(
        `repos/{owner}/{repo}/git/matching-refs/${tagPath(`${stem}-v`)}`,
        '--jq',
        '.[] | [.ref, .object.type, .object.sha] | @tsv'
    );
    return rows.split('\n').flatMap(row => {
        const [ref = '', type, sha] = row.split('\t');
        const name = ref.slice('refs/tags/'.length);
        if (!ref.startsWith(`refs/tags/${stem}-v`) || !version.test(name.slice(stem.length + 2))) return [];
        if (type !== 'tag' || !sha || github(`repos/{owner}/{repo}/git/tags/${sha}`, '--jq', '.message') !== owner) return [];
        return [name];
    });
}

function ownsPreview(release: Release, owner: string): boolean {
    return release.prerelease && (release.body === owner || release.body?.split(/\r?\n/, 1)[0] === `<!-- ${owner} -->`);
}

export function cleanupPreview(number: string, repository: string): void {
    if (!/^[1-9]\d*$/.test(number)) throw new Error('Ожидался номер PR');
    if (!repository) throw new Error('Не указан репозиторий PR');
    const [state, branch = '', source, base] = github(
        `repos/{owner}/{repo}/pulls/${number}`,
        '--jq',
        '[.state, .head.ref, (.head.repo.full_name // ""), .base.ref] | @tsv'
    ).split('\t');
    const original = /^(?:feature|bugfix)\/(.+)$/.exec(branch)?.[1];
    const obsolete = state === 'closed' || (state === 'open' && base && base !== 'main');
    if (!original || source !== repository || !obsolete) return;

    // Старые теги встречаются как с номером задачи, так и без него.
    const stem = original.replace(/^dsh-\d+(?:-|$)/i, '');
    const owner = `DSH preview PR #${number}`;
    const tags = ownedPreviewTags(original, owner);
    if (stem && stem !== original) tags.push(...ownedPreviewTags(stem, owner));
    for (const name of tags) {
        const release = releaseByTag(name);
        if (release && !ownsPreview(release, owner)) continue;
        if (release) github(`repos/{owner}/{repo}/releases/${release.id}`, '-X', 'DELETE');
        github(`repos/{owner}/{repo}/git/refs/${tagPath(name)}`, '-X', 'DELETE');
        console.log(`Удалён предварительный тег ${name}`);
    }
}

if (import.meta.main) {
    configureScriptEnvironment();
    const [mode, number = '', repository = ''] = process.argv.slice(2);
    if (mode !== 'cleanup-preview') throw new Error('Ожидалась команда cleanup-preview');
    cleanupPreview(number, repository);
}
