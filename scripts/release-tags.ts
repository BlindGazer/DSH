import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { releaseNotes } from './release-notes.ts';
import { configureScriptEnvironment, createTemporary } from './temporary.ts';

const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const version =
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-z-][a-z0-9-]*)(?:\.(?:0|[1-9]\d*|\d*[a-z-][a-z0-9-]*))*)?(?:\+[a-z0-9-]+(?:\.[a-z0-9-]+)*)?$/i;
const commitHash = /^[0-9a-f]{40}$/;
const archiveDir = 'artifacts/release';
const archiveName = /^dsh-[a-z0-9-]+\.tgz$/;

interface Manifest {
    readonly version?: string;
}

function branchSuffix(branch: string): string | undefined {
    return /^(?:feature|bugfix)\/(.+)$/.exec(branch)?.[1];
}

export function previewStem(branch: string): string | undefined {
    return branchSuffix(branch)?.replace(/^dsh-\d+(?:-|$)/i, '') || undefined;
}

export function previewTag(stem: string, manifest: string): string {
    const pkg: Manifest = JSON.parse(manifest);
    if (typeof pkg.version !== 'string' || !version.test(pkg.version)) {
        throw new Error('Expected a valid version in the root package.json');
    }
    return `${stem}-v${pkg.version}`;
}

interface PreviewRef {
    readonly name: string;
    readonly owner: string;
}

export function obsoletePreviewTags(refs: readonly PreviewRef[], owner: string, desired?: string): string[] {
    if (desired !== undefined && refs.some(ref => ref.name === desired && ref.owner !== owner)) {
        throw new Error(`Refusing to overwrite tag ${desired}: it is not owned by this PR`);
    }
    return refs.filter(ref => ref.owner === owner && ref.name !== desired).map(ref => ref.name);
}

type PreviewAction = 'update' | 'remove' | 'skip';

type PreviewMode = 'publish' | 'cleanup';

export function previewAction(mode: PreviewMode, state: string, base: string, head: string, verified: string): PreviewAction {
    if (mode === 'cleanup') {
        return state === 'closed' || (state === 'open' && base && base !== 'main') ? 'remove' : 'skip';
    }
    return state === 'open' && base === 'main' && commitHash.test(verified) && head === verified ? 'update' : 'skip';
}

function git(...args: string[]): string {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function github(...args: string[]): string {
    return execFileSync('gh', ['api', ...args], { encoding: 'utf8' }).trim();
}

interface Release {
    readonly id: number;
    readonly tag_name: string;
    readonly draft: boolean;
    readonly prerelease: boolean;
    readonly body: string | null;
    readonly assets: readonly {
        readonly id: number;
        readonly name: string;
        readonly state: string;
        readonly browser_download_url: string;
    }[];
}

function findRelease(path: string): Release | undefined {
    const response = spawnSync('gh', ['api', `repos/{owner}/{repo}/releases/${path}`], { encoding: 'utf8' });
    if (response.status === 0) return JSON.parse(response.stdout);
    if (/\(HTTP 404\)/.test(response.stderr ?? '')) return undefined;
    throw new Error(response.stderr || response.error?.message || 'Could not query GitHub Releases');
}

function releaseByTag(tag: string): Release | undefined {
    const release = findRelease(`tags/${encodeURIComponent(tag)}`);
    if (release) return release;
    // Черновики могут отсутствовать в запросе по тегу, но доступны владельцу токена в списке.
    const rows = github('repos/{owner}/{repo}/releases', '--paginate', '--jq', `.[] | select(.tag_name == ${JSON.stringify(tag)}) | @json`);
    return rows ? JSON.parse(rows) : undefined;
}

function assetPaths(): string[] {
    const expected = readdirSync('packages', { withFileTypes: true })
        .filter(entry => entry.isDirectory() && /^dsh-[a-z0-9-]+$/.test(entry.name))
        .map(entry => `${entry.name}.tgz`)
        .toSorted();
    const actual = readdirSync(archiveDir, { withFileTypes: true })
        .filter(entry => entry.isFile() && archiveName.test(entry.name))
        .map(entry => entry.name)
        .toSorted();
    if (!expected.length || actual.join('\n') !== expected.join('\n')) throw new Error('Expected one archive per package');
    return actual.map(name => `${archiveDir}/${name}`);
}

function ghRelease(...args: string[]): void {
    execFileSync('gh', ['release', ...args], { stdio: 'inherit' });
}

function syncAssets(release: Release | undefined, tag: string, assets: readonly string[]): void {
    for (const asset of assets) {
        const name = asset.split('/').at(-1);
        const existing = release?.assets.find(file => file.name === name);
        if (existing?.state === 'uploaded') continue;
        if (existing) github(`repos/{owner}/{repo}/releases/assets/${existing.id}`, '-X', 'DELETE');
        ghRelease('upload', tag, asset);
    }
}

function tagTarget(ref: string): string {
    return github(
        `repos/{owner}/{repo}/git/matching-refs/${ref}`,
        '--jq',
        `.[] | select(.ref == ${JSON.stringify(`refs/${ref}`)}) | .object.sha`
    );
}

function createTag(ref: string, sha: string): void {
    github('repos/{owner}/{repo}/git/refs', '-f', `ref=refs/${ref}`, '-f', `sha=${sha}`);
    console.log(`Created ${ref} at ${sha}`);
}

function tagPath(name: string): string {
    return `tags/${name.split('/').map(encodeURIComponent).join('/')}`;
}

function previewRefs(stem: string): PreviewRef[] {
    const rows = github(
        `repos/{owner}/{repo}/git/matching-refs/${tagPath(`${stem}-v`)}`,
        '--jq',
        '.[] | [.ref, .object.type, .object.sha] | @tsv'
    );
    return rows.split('\n').flatMap(row => {
        const [ref = '', type, sha] = row.split('\t');
        const name = ref.slice('refs/tags/'.length);
        if (!ref.startsWith(`refs/tags/${stem}-v`) || !version.test(name.slice(stem.length + 2))) return [];
        const owner = type === 'tag' && sha ? github(`repos/{owner}/{repo}/git/tags/${sha}`, '--jq', '.message') : '';
        return [{ name, owner }];
    });
}

function ownsPreview(release: Release, owner: string): boolean {
    return release.prerelease && (release.body === owner || release.body?.split(/\r?\n/, 1)[0] === `<!-- ${owner} -->`);
}

function writeReleaseNotes(directory: string, body: string): string {
    const path = join(directory, 'release-notes.md');
    writeFileSync(path, body, { flag: 'wx' });
    return path;
}

export function reconcilePreview(mode: PreviewMode, number: string, repository: string, verified = ''): void {
    if (!/^[1-9]\d*$/.test(number)) throw new Error('Expected a pull request number');
    if (mode === 'publish') {
        const checkout = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' });
        if (!commitHash.test(verified) || checkout.status !== 0 || checkout.stdout.trim() !== verified) {
            throw new Error('Expected the exact verified PR checkout');
        }
    }
    const [state = '', head = '', branch = '', source = '', base = ''] = github(
        `repos/{owner}/{repo}/pulls/${number}`,
        '--jq',
        '[.state, .head.sha, .head.ref, (.head.repo.full_name // ""), .base.ref] | @tsv'
    ).split('\t');
    const original = branchSuffix(branch);
    const action = previewAction(mode, state, base, head, verified);
    if (!original || source !== repository || action === 'skip') return;
    const stem = previewStem(branch);
    const owner = `DSH preview PR #${number}`;
    let desired: string | undefined;
    if (action === 'update') {
        if (!stem || stem.startsWith('-')) throw new Error('Expected a descriptive preview name after the task ID');
        git('check-ref-format', `refs/tags/${stem}-v0.0.0`);
        const manifest = github(`repos/{owner}/{repo}/contents/package.json?ref=${head}`, '--jq', '.content');
        desired = previewTag(stem, Buffer.from(manifest, 'base64').toString('utf8'));
        const packageDir = `dsh-${stem}`;
        const mainPackages = github('repos/{owner}/{repo}/contents/packages?ref=main', '--jq', '.[] | select(.type == "dir") | .name');
        if (
            mainPackages.split('\n').includes(packageDir) ||
            readdirSync('packages', { withFileTypes: true }).some(entry => entry.isDirectory() && entry.name === packageDir)
        ) {
            throw new Error(`Preview name ${stem} is reserved for stable tags`);
        }
    }
    // Старые выпуски содержат номер задачи. Ищем их и при обновлении, и при закрытии PR.
    const refs = previewRefs(original);
    if (stem && stem !== original) refs.push(...previewRefs(stem));
    const obsolete = obsoletePreviewTags(refs, owner, desired);
    if (desired !== undefined) {
        const release = releaseByTag(desired);
        if (release && !ownsPreview(release, owner)) throw new Error(`Release ${desired} is not owned by this PR`);
        const ref = tagPath(desired);
        const assets = assetPaths();
        using notes = createTemporary(process.env.VITEST ? 'tests' : 'scripts');
        const notesPath = writeReleaseNotes(notes.path, `<!-- ${owner} -->\n\n${releaseNotes(verified)}`);
        if (release) ghRelease('upload', desired, ...assets, '--clobber');
        // Аннотация позволяет чистить только теги этого PR, не затрагивая стабильные и ручные теги.
        const object = github(
            'repos/{owner}/{repo}/git/tags',
            '-f',
            `tag=${desired}`,
            '-f',
            `message=${owner}`,
            '-f',
            `object=${head}`,
            '-f',
            'type=commit',
            '-f',
            'tagger[name]=github-actions[bot]',
            '-f',
            'tagger[email]=41898282+github-actions[bot]@users.noreply.github.com',
            '--jq',
            '.sha'
        );
        if (refs.some(entry => entry.name === desired)) {
            github(`repos/{owner}/{repo}/git/refs/${ref}`, '-X', 'PATCH', '-f', `sha=${object}`, '-F', 'force=true');
        } else {
            createTag(`tags/${desired}`, object);
        }
        if (!release) {
            ghRelease(
                'create',
                desired,
                ...assets,
                '--verify-tag',
                '--draft',
                '--prerelease',
                '--title',
                desired,
                '--notes-file',
                notesPath
            );
            ghRelease('edit', desired, '--draft=false');
        } else {
            ghRelease('edit', desired, '--notes-file', notesPath, ...(release.draft ? ['--draft=false'] : []));
        }
        for (const oldAsset of release?.assets ?? []) {
            if (!assets.some(path => path.endsWith(`/${oldAsset.name}`))) {
                github(`repos/{owner}/{repo}/releases/assets/${oldAsset.id}`, '-X', 'DELETE');
            }
        }
        const published = findRelease(`tags/${encodeURIComponent(desired)}`);
        const links = assets.map(path => {
            const name = path.slice(archiveDir.length + 1);
            const asset = published?.assets.find(file => file.name === name && file.state === 'uploaded');
            if (!asset) throw new Error(`Missing published asset ${name}`);
            return `- [${name}](${asset.browser_download_url})`;
        });
        console.log(`Install the verified PR build\nVerified commit: ${head}\n${links.join('\n')}`);
        console.log(`Published preview ${desired} at ${head}`);
    }
    for (const name of obsolete) {
        const release = releaseByTag(name);
        if (release && !ownsPreview(release, owner)) continue;
        if (release) github(`repos/{owner}/{repo}/releases/${release.id}`, '-X', 'DELETE');
        github(`repos/{owner}/{repo}/git/refs/${tagPath(name)}`, '-X', 'DELETE');
        console.log(`Removed preview ${name}`);
    }
}

function rootVersion(commit: string): string {
    const manifest: Manifest = JSON.parse(git('show', `${commit}:package.json`));
    if (!manifest.version || !stableVersion.test(manifest.version)) throw new Error('Expected a stable root version');
    return manifest.version;
}

function increases(before: string, after: string): boolean {
    const oldParts = before.split('.');
    const newParts = after.split('.');
    const firstChange = newParts.findIndex((part, index) => part !== oldParts[index]);
    const oldPart = oldParts[firstChange];
    const newPart = newParts[firstChange];
    return oldPart !== undefined && newPart !== undefined && BigInt(newPart) > BigInt(oldPart);
}

export function stableReleaseVersion(previous: string, next: string, legacyBase: boolean): string | undefined {
    if (previous === next) return undefined;
    if (legacyBase && previous === '2.0.0' && next === '1.0.1') return next;
    if (!increases(previous, next)) throw new Error(`Root version must increase: ${previous} -> ${next}`);
    return next;
}

function stableCandidate(before: string, after: string): string | undefined {
    if (!commitHash.test(before) || !commitHash.test(after)) throw new Error('Expected exact commit hashes');
    return stableReleaseVersion(rootVersion(before), rootVersion(after), before === '6b2417af8a5ee39b770cd0f5b1a7037d682e2992');
}

export function publishStable(before: string, after: string): void {
    if (git('rev-parse', 'HEAD') !== after) throw new Error('Expected the exact main push checkout');
    const tag = stableCandidate(before, after);
    if (!tag) return;
    const target = tagTarget(`tags/${tag}`);
    if (target && target !== after) throw new Error(`Refusing to move stable tag ${tag}`);
    const release = releaseByTag(tag);
    if (release && (!target || release.prerelease || !release.body?.includes(`<!-- DSH source: ${after} -->`))) {
        throw new Error(`Refusing to overwrite release ${tag}`);
    }
    if (!release || release.draft) {
        const latest = findRelease('latest');
        if (latest && latest.tag_name !== tag && stableVersion.test(latest.tag_name) && !increases(latest.tag_name, tag)) {
            throw new Error(`Release ${tag} must be newer than ${latest.tag_name}`);
        }
        const assets = assetPaths();
        using notes = createTemporary(process.env.VITEST ? 'tests' : 'scripts');
        const notesPath = writeReleaseNotes(notes.path, `${releaseNotes(after)}\n<!-- DSH source: ${after} -->\n`);
        if (!target) createTag(`tags/${tag}`, after);
        if (!release) ghRelease('create', tag, ...assets, '--verify-tag', '--draft', '--title', tag, '--notes-file', notesPath);
        else syncAssets(release, tag, assets);
        ghRelease('edit', tag, '--draft=false', '--latest');
    }
}

if (import.meta.main) {
    configureScriptEnvironment();
    const [mode, first = '', second = '', third = ''] = process.argv.slice(2);
    if (mode === 'preview-versioned') reconcilePreview('publish', first, second, third);
    else if (mode === 'cleanup-preview') reconcilePreview('cleanup', first, second);
    else if (mode === 'check-stable') stableCandidate(first, second);
    else if (mode === 'check-notes') releaseNotes(first);
    else if (mode === 'stable') publishStable(first, second);
    else throw new Error('Expected preview-versioned, cleanup-preview, check-stable, check-notes or stable release mode');
}
