import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createTemporary } from './temporary.ts';

const version =
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-z-][a-z0-9-]*)(?:\.(?:0|[1-9]\d*|\d*[a-z-][a-z0-9-]*))*)?(?:\+[a-z0-9-]+(?:\.[a-z0-9-]+)*)?$/i;

interface Pull {
    number: number;
    state: string;
    head: { ref: string; sha: string; repo: { full_name: string } | null };
    base: { ref: string; sha: string; repo: { full_name: string } };
}

interface Ref {
    ref: string;
    object: { type: string; sha: string };
}

interface Release {
    id: number;
    tag_name: string;
    prerelease: boolean;
    body: string | null;
}

function fullSha(value: string): boolean {
    return typeof value === 'string' && /^(?!0{40}$)[a-f0-9]{40}$/.test(value);
}

function validRef(name: string): boolean {
    return (
        typeof name === 'string' &&
        !/[\s~^:?*[\\]/.test(name) &&
        !name.includes('..') &&
        !name.includes('@{') &&
        !name.endsWith('.') &&
        name.split('/').every(part => part && !part.startsWith('.') && !part.endsWith('.lock'))
    );
}

function refPath(name: string): string {
    return name.split('/').map(encodeURIComponent).join('/');
}

function ownsPreview(release: Release, name: string, owner: string): boolean {
    return (
        Number.isSafeInteger(release.id) &&
        release.id > 0 &&
        release.tag_name === name &&
        release.prerelease === true &&
        (release.body === owner || release.body?.split(/\r?\n/, 1)[0] === `<!-- ${owner} -->`)
    );
}

// publishedHead передаёт только издатель после проверки нового Pre-release.
export function cleanupPreview(number: string, repository: string, publishedHead?: string): void {
    if (typeof number !== 'string' || !/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number)))
        throw new Error('Ожидался номер PR');
    if (!/^[a-z0-9-]+\/(?!\.{1,2}$)[a-z0-9._-]+$/i.test(repository) || process.env.GITHUB_REPOSITORY !== repository) {
        throw new Error('Неверный репозиторий PR');
    }
    if (publishedHead !== undefined && !fullSha(publishedHead)) throw new Error('Ожидался полный SHA публикации');
    const token = process.env.GH_TOKEN;
    if (!token) throw new Error('Не задан GH_TOKEN');

    using run = createTemporary(process.env.VITEST ? 'tests' : 'scripts');
    const env = {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        HOME: run.path,
        USERPROFILE: run.path,
        TMPDIR: run.path,
        TMP: run.path,
        TEMP: run.path,
        GH_CONFIG_DIR: join(run.path, 'gh'),
        GH_HOST: 'github.com',
        GH_TOKEN: token,
        GH_PROMPT_DISABLED: '1'
    };
    function github(path: string, ...args: string[]): string {
        return execFileSync('gh', ['api', `repos/${repository}/${path}`, ...args], {
            cwd: run.path,
            env,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024,
            timeout: 30000
        });
    }
    function api<T>(path: string, ...args: string[]): T {
        return JSON.parse(github(path, ...args));
    }
    function readPull(): Pull | undefined {
        const pr = api<Pull>(`pulls/${number}`);
        if (
            pr.number !== Number(number) ||
            pr.head.repo?.full_name !== repository ||
            pr.base.repo.full_name !== repository ||
            !fullSha(pr.head.sha) ||
            !fullSha(pr.base.sha) ||
            !validRef(pr.head.ref) ||
            !validRef(pr.base.ref) ||
            !/^(feature|bugfix)\//.test(pr.head.ref)
        )
            return;
        if (publishedHead === undefined) {
            if (pr.state === 'closed' || (pr.state === 'open' && pr.base.ref !== 'main')) return pr;
        } else if (pr.state === 'open' && pr.base.ref === 'main' && pr.head.sha === publishedHead) {
            const head = api<Ref>(`git/ref/heads/${refPath(pr.head.ref)}`);
            if (head.ref === `refs/heads/${pr.head.ref}` && head.object.type === 'commit' && head.object.sha === publishedHead) return pr;
        }
        return undefined;
    }
    const initial = readPull();
    if (!initial) return;
    const { state, head, base } = initial;
    const owner = `DSH preview PR #${number}`;
    const original = head.ref.slice(head.ref.indexOf('/') + 1);
    const stem = original.replace(/^dsh-\d+(?:-|$)/i, '');

    function releases(name: string): Release[] {
        // Список включает черновики, не всегда доступные в запросе по тегу.
        const pages = api<Release[][]>('releases?per_page=100', '--paginate', '--slurp');
        if (
            !pages.length ||
            pages.some(page => !Array.isArray(page) || page.some(entry => typeof entry?.tag_name !== 'string' || !entry.tag_name))
        ) {
            throw new Error('GitHub вернул неполный список выпусков');
        }
        return pages.flat().filter(entry => entry.tag_name === name);
    }
    function current(tag: Ref): boolean {
        const pr = readPull();
        if (
            !pr ||
            pr.state !== state ||
            pr.head.ref !== head.ref ||
            pr.head.sha !== head.sha ||
            pr.base.ref !== base.ref ||
            pr.base.sha !== base.sha
        )
            return false;
        const ref = api<Ref>(`git/ref/${refPath(tag.ref.slice('refs/'.length))}`);
        return ref.ref === tag.ref && ref.object.type === 'tag' && ref.object.sha === tag.object.sha;
    }

    // Старые теги встречаются как с номером задачи, так и без него.
    for (const prefix of new Set([original, stem])) {
        if (!validRef(prefix)) continue;
        const refs = api<Ref[]>(`git/matching-refs/tags/${refPath(prefix)}-v`);
        for (const tag of refs) {
            const start = `refs/tags/${prefix}-v`;
            if (!tag.ref.startsWith(start) || !version.test(tag.ref.slice(start.length))) continue;
            if (tag.object.type !== 'tag' || !fullSha(tag.object.sha)) continue;
            const name = tag.ref.slice('refs/tags/'.length);
            const annotation = api<{ sha: string; tag: string; message: string }>(`git/tags/${tag.object.sha}`);
            if (annotation.sha !== tag.object.sha || annotation.tag !== name || annotation.message.replace(/\r?\n$/, '') !== owner)
                continue;

            const matches = releases(name);
            if (matches.length > 1) continue;
            const [release] = matches;
            if (release) {
                if (!ownsPreview(release, name, owner) || !current(tag)) continue;
                const latest = api<Release>(`releases/${release.id}`);
                if (latest.id !== release.id || !ownsPreview(latest, name, owner)) continue;
                github(`releases/${release.id}`, '-X', 'DELETE');
            }
            // DELETE не условный: заново проверяем выпуски, PR и точную ссылку перед удалением тега.
            if (releases(name).length || !current(tag)) continue;
            github(`git/refs/tags/${refPath(name)}`, '-X', 'DELETE');
            console.log(`Удалён предварительный тег ${name}`);
        }
    }
}
