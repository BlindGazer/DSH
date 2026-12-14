import type * as ChildProcess from 'node:child_process';
import { type ExecFileSyncOptions, execFileSync, type SpawnSyncOptions, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { testTempDir } from '../packages/test-temp.ts';
import { releaseNotes } from './release-notes.ts';
import {
    obsoletePreviewTags,
    previewAction,
    previewStem,
    previewTag,
    publishStable,
    reconcilePreview,
    stableReleaseVersion
} from './release-tags.ts';

const command = vi.hoisted(() => ({
    github: (...args: string[]): string | undefined => {
        throw new Error(`Unexpected GitHub command: ${args.join(' ')}`);
    }
}));

vi.mock('node:child_process', async importOriginal => {
    const original = await importOriginal<typeof ChildProcess>();
    return {
        ...original,
        execFileSync(file: string, args: string[], options: ExecFileSyncOptions) {
            if (file === 'gh') return command.github(...args) ?? '';
            if (file === 'git' && ['fetch', 'push', 'rm'].includes(args[0] ?? ''))
                throw new Error(`Unexpected Git write: ${args.join(' ')}`);
            return original.execFileSync(file, args, options);
        },
        spawnSync(file: string, args: string[], options: SpawnSyncOptions) {
            if (file !== 'gh') return original.spawnSync(file, args, options);
            const stdout = command.github(...args);
            return stdout === undefined ? { status: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' } : { status: 0, stdout, stderr: '' };
        }
    };
});

const note = (ru: string, en: string) => `## Русский\n\n- ${ru}\n\n## English\n\n- ${en}\n`;
const notesPath = 'docs/current-release.md';
const archivePath = 'artifacts/release/dsh-test.tgz';
const script = fileURLToPath(new URL('./release-tags.ts', import.meta.url));
const workflow = new URL('../.github/workflows/release-tags.yml', import.meta.url);
const repository = 'example/repo';
const tag = 'versions-support-v2.0.10';
const owner = 'DSH preview PR #1';
const marker = `<!-- ${owner} -->`;

interface GitFixture {
    cwd: string;
    git: (...args: string[]) => string;
    commit: (version: string, notes?: string) => string;
    cli: (...args: string[]) => ReturnType<typeof spawnSync>;
}

function withGit(run: (fixture: GitFixture) => void): void {
    const previous = process.cwd();
    const cwd = mkdtempSync(join(testTempDir(), 'dsh-release-tags-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    const originalGithub = command.github;
    vi.stubEnv('GITHUB_OUTPUT', join(cwd, 'github-output'));
    vi.stubEnv('GITHUB_STEP_SUMMARY', join(cwd, 'unused-summary'));
    try {
        git('init', '--quiet', '--template=');
        git('config', 'core.autocrlf', 'false');
        mkdirSync(join(cwd, 'docs', 'changelog'), { recursive: true });
        mkdirSync(join(cwd, 'packages', 'dsh-test'), { recursive: true });
        mkdirSync(join(cwd, 'artifacts', 'release'), { recursive: true });
        writeFileSync(join(cwd, 'docs', 'changelog', 'old.md'), 'Not a release note');
        process.chdir(cwd);
        run({
            cwd,
            git,
            commit(version, notes) {
                writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }));
                if (notes === undefined) rmSync(join(cwd, notesPath), { force: true });
                else writeFileSync(join(cwd, notesPath), notes);
                git('add', '--', 'package.json', 'docs');
                git(
                    '-c',
                    'user.name=Test',
                    '-c',
                    'user.email=test@example.invalid',
                    '-c',
                    'commit.gpgsign=false',
                    '-c',
                    'core.hooksPath=.',
                    'commit',
                    '--quiet',
                    '-m',
                    version
                );
                const sha = git('rev-parse', 'HEAD');
                writeFileSync(join(cwd, archivePath), sha);
                return sha;
            },
            cli(...args) {
                return spawnSync(process.execPath, [script, ...args], {
                    cwd,
                    encoding: 'utf8',
                    ...(args[0] === 'cleanup-notes' ? { env: { ...process.env, PATH: '' } } : {})
                });
            }
        });
    } finally {
        command.github = originalGithub;
        vi.unstubAllEnvs();
        process.chdir(previous);
        rmSync(cwd, { recursive: true, force: true });
    }
}

interface FakeRelease {
    id: number;
    tag_name: string;
    draft: boolean;
    prerelease: boolean;
    body: string;
    assets: readonly { name: string; state: string; browser_download_url: string; payload: string }[];
}

function releaseAssets(args: readonly string[]): FakeRelease['assets'] {
    return args
        .filter(arg => arg === archivePath)
        .map(path => ({
            name: 'dsh-test.tgz',
            state: 'uploaded',
            browser_download_url: 'https://example.invalid/dsh-test.tgz',
            payload: readFileSync(path, 'utf8')
        }));
}

function fakeGithub() {
    const api = 'repos/{owner}/{repo}';
    const refs = new Map<string, string>();
    const objects = new Map<string, { sha: string; owner: string }>();
    const releases = new Map<string, FakeRelease>();
    const writes: string[][] = [];
    const pr = { head: '', state: 'open', branch: 'feature/versions-support' };

    command.github = (...args) => {
        const [group, action, name = ''] = args;
        const field = (key: string) => args.find(arg => arg.startsWith(`${key}=`))?.slice(key.length + 1) ?? '';
        if (group === 'api') {
            if (action === `${api}/pulls/1`) return [pr.state, pr.head, pr.branch, repository, 'main'].join('\t');
            if (action === `${api}/contents/package.json?ref=${pr.head}`) return Buffer.from('{"version":"2.0.10"}').toString('base64');
            if (action === `${api}/contents/packages?ref=main`) return 'dsh-test';
            const matching = `${api}/git/matching-refs/tags/`;
            if (action?.startsWith(matching) && action.endsWith('-v')) {
                const prefix = decodeURIComponent(action.slice(matching.length));
                return [...refs]
                    .filter(([ref]) => ref.startsWith(prefix))
                    .map(([ref, object]) => `refs/tags/${ref}\t${objects.has(object) ? 'tag' : 'commit'}\t${object}`)
                    .join('\n');
            }
            if (action === `${api}/git/matching-refs/tags/2.0.10`) return refs.get('2.0.10') ?? '';
            if (action?.startsWith(`${api}/git/tags/`)) return objects.get(action.slice(`${api}/git/tags/`.length))?.owner ?? '';
            if (action?.startsWith(`${api}/releases/tags/`)) {
                const release = releases.get(decodeURIComponent(action.slice(`${api}/releases/tags/`.length)));
                return release === undefined ? undefined : JSON.stringify(release);
            }
            if (action === `${api}/releases/latest`) {
                const latest = releases.get('2.0.9');
                return latest === undefined ? undefined : JSON.stringify(latest);
            }
            if (action === `${api}/releases` && args.includes('--paginate')) return '';
            writes.push(args);
            if (action === `${api}/git/tags`) {
                const object = String(objects.size + 1).padStart(40, '0');
                objects.set(object, { sha: field('object'), owner: field('message') });
                return object;
            }
            if (action === `${api}/git/refs`) {
                refs.set(field('ref').replace('refs/tags/', ''), field('sha'));
                return '';
            }
            if (action?.startsWith(`${api}/git/refs/tags/`)) {
                const ref = action.slice(`${api}/git/refs/tags/`.length);
                if (args.includes('DELETE')) refs.delete(ref);
                else if (args.includes('PATCH')) refs.set(ref, field('sha'));
                else throw new Error(`Unexpected ref command: ${args.join(' ')}`);
                return '';
            }
            if (action?.startsWith(`${api}/releases/`) && args.includes('DELETE')) {
                for (const [ref, release] of releases) if (action.endsWith(`/${release.id}`)) releases.delete(ref);
                return '';
            }
        }
        if (group === 'release') {
            writes.push(args);
            const existing = releases.get(name);
            const file = args[args.indexOf('--notes-file') + 1];
            const body = args.includes('--notes-file') && file ? readFileSync(file, 'utf8') : (existing?.body ?? '');
            if (action === 'create') {
                releases.set(name, {
                    id: releases.size + 1,
                    tag_name: name,
                    draft: true,
                    prerelease: args.includes('--prerelease'),
                    body,
                    assets: releaseAssets(args)
                });
                return '';
            }
            if (action === 'edit' && existing) {
                releases.set(name, { ...existing, body, draft: existing.draft && !args.includes('--draft=false') });
                return '';
            }
            if (action === 'upload' && existing && args.includes('--clobber')) {
                releases.set(name, { ...existing, assets: releaseAssets(args) });
                return '';
            }
        }
        throw new Error(`Unexpected GitHub command: ${args.join(' ')}`);
    };

    return {
        refs,
        objects,
        releases,
        writes,
        pr,
        target(name: string) {
            const ref = refs.get(name);
            return ref === undefined ? undefined : (objects.get(ref)?.sha ?? ref);
        }
    };
}

describe('stable releases', () => {
    test.each([
        ['2.0.9', '2.0.10'],
        ['2.0.9', '2.1.0'],
        ['2.1.0', '3.0.0']
    ])('releases %s -> %s using the root manifest', (before, after) => {
        expect(stableReleaseVersion(before, after, false)).toBe(after);
    });

    test('skips unchanged versions', () => {
        expect(stableReleaseVersion('1.0.1', '1.0.1', false)).toBeUndefined();
    });

    test('allows only the approved migration from the legacy base', () => {
        expect(stableReleaseVersion('2.0.0', '1.0.1', true)).toBe('1.0.1');
        expect(() => stableReleaseVersion('2.0.0', '1.0.1', false)).toThrow('Root version must increase');
        expect(() => stableReleaseVersion('2.0.0', '1.0.0', true)).toThrow('Root version must increase');
    });
});

describe('release notes from Git', () => {
    test('returns the full document at the requested SHA, not HEAD or the working tree', () => {
        withGit(({ cwd, commit, cli }) => {
            const expected = `${note('Исправление', 'Fix')}\n### Details\n\nMore context.\n`;
            const verified = commit('2.0.9', expected);
            commit('2.0.10', 'Invalid notes at HEAD');
            writeFileSync(join(cwd, notesPath), note('Локально', 'Working tree'));

            expect(releaseNotes(verified, cwd).trimEnd()).toBe(expected.trimEnd());
            expect(cli('check-notes', verified).status).toBe(0);
        });
    });

    test.each([
        ['missing file', undefined, /docs\/current-release\.md/],
        ['missing Russian heading', '## English\n\n- Fix\n', /docs\/current-release\.md.*Русский/],
        ['missing English heading', '## Русский\n\n- Исправление\n', /docs\/current-release\.md.*English/],
        ['blank list item', note('Исправление', '   '), /docs\/current-release\.md.*non-empty list item/i]
    ])('requests correction of %s before publication', (_case, notes, message) => {
        withGit(({ cwd, commit, cli }) => {
            const invalid = commit('2.0.9', notes);
            writeFileSync(join(cwd, notesPath), note('Локально', 'Working tree'));

            expect(() => releaseNotes(invalid, cwd)).toThrow(message);
            const result = cli('check-notes', invalid);
            expect(result.status).toBe(1);
            expect(result.stderr).toMatch(message);
        });
    });

    test('check-stable checks versions independently of notes and does not write tags', () => {
        withGit(({ git, commit, cli }) => {
            const first = commit('2.0.9');
            const second = commit('2.0.10');

            expect(cli('check-stable', first, second).status).toBe(0);
            const downgrade = cli('check-stable', second, first);
            expect(downgrade.status).toBe(1);
            expect(downgrade.stderr).toContain('Root version must increase: 2.0.10 -> 2.0.9');
            expect(git('tag', '--list')).toBe('');
        });
    });

    test('no longer exposes notes cleanup in the CLI or workflow', () => {
        withGit(({ git, commit, cli }) => {
            const after = commit('2.0.10', note('Выпущено', 'Published'));
            const result = cli('cleanup-notes', after, '2.0.10');

            expect(result.status).toBe(1);
            expect(result.stderr).toMatch(/Expected .*release mode/);
            expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
            expect(readFileSync(workflow, 'utf8')).not.toMatch(/cleanup-notes|changelog-cleanup|pull-requests:\s+write/);
        });
    });
});

describe('release workflow', () => {
    const source = readFileSync(workflow, 'utf8');

    test('validates the proposed merge and PR head before installing dependencies', () => {
        const verify = source.split(/^ {2}preview:/m)[0] ?? '';
        expect(verify).toMatch(/HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
        expect(verify).toMatch(
            /check-stable "\$BASE_SHA" "\$GITHUB_SHA"\s+[^\n]+check-notes "\$GITHUB_SHA"\s+[^\n]+check-notes "\$HEAD_SHA"[\s\S]*?git checkout --detach "\$HEAD_SHA"[\s\S]*?pnpm install --frozen-lockfile/
        );
    });

    test('publishes from the checked out event SHA in each job', () => {
        const [, preview = ''] = source.split(/^ {2}preview:/m);
        const [, stable = ''] = source.split(/^ {2}stable:/m);
        const publishPreview = preview.split(/^ {2}cleanup-preview:/m)[0];
        expect(publishPreview).toMatch(/ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
        expect(publishPreview).toMatch(/VERIFIED_HEAD: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
        expect(publishPreview).toContain('preview-versioned "$PR_NUMBER" "$GITHUB_REPOSITORY" "$VERIFIED_HEAD"');
        expect(stable).toMatch(/ref: \$\{\{ github\.sha \}\}/);
        expect(stable).toContain('stable "$BEFORE" "$GITHUB_SHA"');
    });
});

describe('publication', () => {
    test('stable attaches notes and assets from the exact push SHA and skips a later push at the same version', () => {
        withGit(({ cwd, git, commit }) => {
            const before = commit('2.0.9', note('Раньше', 'Earlier'));
            const expected = note('Выпущено', 'Published');
            const after = commit('2.0.10', expected);
            const github = fakeGithub();
            github.releases.set('2.0.9', {
                id: 1,
                tag_name: '2.0.9',
                draft: false,
                prerelease: false,
                body: 'Previous release',
                assets: []
            });
            writeFileSync(join(cwd, notesPath), note('Локально', 'Working tree'));

            publishStable(before, after);

            expect(github.target('2.0.10')).toBe(after);
            const release = github.releases.get('2.0.10');
            expect(release).toMatchObject({ draft: false, prerelease: false, assets: [{ payload: after }] });
            const body = release?.body;
            expect(body).toContain(expected.trimEnd());
            expect(body).toContain(`<!-- DSH source: ${after} -->`);
            expect(body).not.toMatch(/Earlier|Working tree/);
            expect(git('rev-parse', 'HEAD')).toBe(after);
            expect(readFileSync(join(cwd, notesPath), 'utf8')).toBe(note('Локально', 'Working tree'));

            const later = commit('2.0.10', note('Позже', 'Later'));
            const writes = github.writes.length;
            publishStable(after, later);

            expect(github.writes).toHaveLength(writes);
            expect(github.target('2.0.10')).toBe(after);
            expect(github.releases.get('2.0.10')).toStrictEqual(release);
            expect(git('rev-parse', 'HEAD')).toBe(later);
            expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
            expect(git('branch', '--list', 'changelog-cleanup/*')).toBe('');
            expect(existsSync(join(cwd, 'github-output'))).toBe(false);
        });
    });

    test('stable rejects invalid notes without writing a tag or release', () => {
        withGit(({ commit }) => {
            const before = commit('2.0.9', note('Раньше', 'Earlier'));
            const after = commit('2.0.10', '## English\n\n- Missing Russian\n');
            const github = fakeGithub();

            expect(() => publishStable(before, after)).toThrow(/docs\/current-release\.md/);
            expect(github.writes).toStrictEqual([]);
        });
    });

    test('same-version preview pushes update the existing release; invalid and late stale pushes do not change it', () => {
        withGit(({ cwd, git, commit }) => {
            const github = fakeGithub();
            const firstNotes = note('Первая версия', 'First preview');
            const first = commit('2.0.10', firstNotes);
            github.pr.head = first;
            writeFileSync(join(cwd, notesPath), note('Локально', 'Working tree'));
            using log = vi.spyOn(console, 'log').mockImplementation(() => {});
            reconcilePreview('publish', '1', repository, first);
            expect(log).toHaveBeenCalledWith(
                `Install the verified PR build\nVerified commit: ${first}\n- [dsh-test.tgz](https://example.invalid/dsh-test.tgz)`
            );
            expect(existsSync(join(cwd, 'unused-summary'))).toBe(false);
            expect(github.target(tag)).toBe(first);
            const initial = github.releases.get(tag);
            expect(initial).toMatchObject({
                body: `${marker}\n\n${firstNotes}`,
                draft: false,
                prerelease: true,
                assets: [{ payload: first }]
            });

            const invalid = commit('2.0.10', note('Нет перевода', '   '));
            github.pr.head = invalid;
            const writes = github.writes.length;
            expect(() => reconcilePreview('publish', '1', repository, invalid)).toThrow(/docs\/current-release\.md/);
            expect(github.writes).toHaveLength(writes);
            expect(github.target(tag)).toBe(first);
            expect(github.releases.get(tag)).toStrictEqual(initial);

            if (!initial) throw new Error('Expected a published preview');
            const latestNotes = note('Обновление', 'Latest preview');
            const latest = commit('2.0.10', latestNotes);
            github.pr.head = latest;
            reconcilePreview('publish', '1', repository, latest);
            expect(github.target(tag)).toBe(latest);
            const updated = github.releases.get(tag);
            expect(updated).toMatchObject({
                id: initial.id,
                body: `${marker}\n\n${latestNotes}`,
                draft: false,
                assets: [{ payload: latest }]
            });
            expect(github.writes.filter(args => args[0] === 'release' && args[1] === 'create')).toHaveLength(1);

            git('checkout', '--quiet', '--detach', first);
            writeFileSync(join(cwd, archivePath), first);
            const updatedWrites = github.writes.length;
            reconcilePreview('publish', '1', repository, first);
            expect(github.writes).toHaveLength(updatedWrites);
            expect(github.target(tag)).toBe(latest);
            expect(github.releases.get(tag)).toStrictEqual(updated);
            expect(git('rev-parse', 'HEAD')).toBe(first);
            expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
        });
    });

    test.each([
        ['feature/dsh-8-test', 'reserved for stable tags'],
        ['bugfix/DSH-42', 'Expected a descriptive preview name']
    ])('rejects an invalid or reserved normalized name for %s before writing', (branch, reason) => {
        withGit(({ commit }) => {
            const github = fakeGithub();
            github.pr.head = commit('2.0.10', note('Проверка', 'Preview'));
            github.pr.branch = branch;
            expect(() => reconcilePreview('publish', '1', repository, github.pr.head)).toThrow(reason);
            expect(github.writes).toHaveLength(0);
        });
    });

    test('replaces the numbered preview only after successful publication and preserves foreign tags', () => {
        withGit(({ commit }) => {
            const github = fakeGithub();
            const head = commit('2.0.10', note('Проверка', 'Preview'));
            github.pr.head = head;
            github.pr.branch = 'feature/dsh-8-versions-support';
            const legacy = `dsh-8-${tag}`;
            github.objects.set('previous', { sha: head, owner });
            github.refs.set(legacy, 'previous');
            github.releases.set(legacy, { id: 1, tag_name: legacy, draft: false, prerelease: true, body: marker, assets: [] });
            github.refs.set('dsh-8-versions-support-v1.0.0', 'manual');
            github.refs.set(tag, 'unrelated');
            github.objects.set('unrelated', { sha: head, owner: 'DSH preview PR #2' });

            expect(() => reconcilePreview('publish', '1', repository, head)).toThrow('not owned by this PR');
            expect(github.writes).toHaveLength(0);
            github.refs.delete(tag);

            const api = command.github;
            command.github = (...args) => {
                if (args[1] === 'edit' && args[2] === tag) throw new Error('Publication failed');
                return api(...args);
            };
            expect(() => reconcilePreview('publish', '1', repository, head)).toThrow('Publication failed');
            expect(github.refs.get(legacy)).toBe('previous');
            expect(github.releases.has(legacy)).toBe(true);
            command.github = api;

            reconcilePreview('publish', '1', repository, head);
            expect(github.target(tag)).toBe(head);
            expect(github.releases.get(tag)).toMatchObject({ draft: false, assets: [{ payload: head }] });
            expect(github.refs.has(legacy)).toBe(false);
            expect(github.releases.has(legacy)).toBe(false);
            expect(github.refs.get('dsh-8-versions-support-v1.0.0')).toBe('manual');
        });
    });

    test('closing the PR cleans up owned previews with current and legacy bodies but preserves another PR', () => {
        withGit(({ commit }) => {
            const github = fakeGithub();
            const expected = note('Предпросмотр', 'Preview');
            const head = commit('2.0.10', expected);
            github.pr.head = head;
            reconcilePreview('publish', '1', repository, head);
            const published = github.releases.get(tag);
            if (!published) throw new Error('Expected a published preview');
            github.pr.branch = 'bugfix/DSH-42-versions-support';
            const legacy = 'DSH-42-versions-support-v2.0.9';
            const unrelated = 'versions-support-v2.0.8';
            github.releases.set(legacy, { ...published, id: 2, tag_name: legacy, body: owner });
            github.releases.set(unrelated, { ...published, id: 3, tag_name: unrelated, body: '<!-- DSH preview PR #2 -->' });
            github.objects.set('legacy', { sha: head, owner });
            github.objects.set('unrelated', { sha: head, owner: 'DSH preview PR #2' });
            github.refs.set(legacy, 'legacy');
            github.refs.set(unrelated, 'unrelated');
            const mismatched = 'DSH-42-versions-support-v2.0.7';
            github.refs.set(mismatched, 'legacy');
            github.releases.set(mismatched, { ...published, id: 4, tag_name: mismatched, prerelease: false });
            github.pr.state = 'closed';

            reconcilePreview('cleanup', '1', repository);

            expect([...github.releases.keys()]).toStrictEqual([unrelated, mismatched]);
            expect([...github.refs.keys()]).toStrictEqual([unrelated, mismatched]);
        });
    });
});

describe('preview tag', () => {
    test('rejects publication from a checkout other than the verified commit', () => {
        withGit(({ commit }) => {
            commit('2.0.10', note('Локально', 'Checkout'));
            expect(() => reconcilePreview('publish', '1', repository, 'a'.repeat(40))).toThrow('Expected the exact verified PR checkout');
        });
    });

    test.each([
        ['feature/versions-support', 'versions-support-v2.0.0'],
        ['feature/DSH-42-absolute-router', 'absolute-router-v2.0.0'],
        ['feature/dsh-8-improve-usability', 'improve-usability-v2.0.0'],
        ['bugfix/Dsh-103-router-42', 'router-42-v2.0.0'],
        ['feature/dsh-unused-code', 'dsh-unused-code-v2.0.0'],
        ['feature/astra-6.3', 'astra-6.3-v2.0.0'],
        ['feature/team-dsh-8-router', 'team-dsh-8-router-v2.0.0'],
        ['feature/dsh-8', undefined],
        ['bugfix/DSH-8-', undefined],
        ['bugfix/proxy-timeout', 'proxy-timeout-v2.0.0'],
        ['feature/team/router', 'team/router-v2.0.0'],
        ['docs/versioning', undefined]
    ])('derives versioned tag from %s', (branch, expected) => {
        const stem = previewStem(branch);
        expect(stem === undefined ? undefined : previewTag(stem, '{"version":"2.0.0"}')).toBe(expected);
    });

    test('rejects a missing version rather than publishing an unversioned tag', () => {
        expect(() => previewTag('versions-support', '{}')).toThrow('Expected a valid version');
    });

    const refs = [
        { name: 'versions-support-v2.0.0', owner: 'PR #1' },
        { name: 'versions-support-v2.0.1', owner: 'PR #1' },
        { name: 'versions-support-v2.0.2', owner: '' },
        { name: 'versions-support-v2.0.3', owner: 'PR #2' }
    ];

    test('removes the previous version but preserves the current and unrelated tags', () => {
        expect(obsoletePreviewTags(refs, 'PR #1', 'versions-support-v2.0.1')).toEqual(['versions-support-v2.0.0']);
    });

    test('closing removes all tags owned by the PR', () => {
        expect(obsoletePreviewTags(refs, 'PR #1')).toEqual(['versions-support-v2.0.0', 'versions-support-v2.0.1']);
    });

    test('refuses to take over a tag from another PR or a manual tag', () => {
        expect(() => obsoletePreviewTags(refs, 'PR #2', 'versions-support-v2.0.1')).toThrow('not owned by this PR');
        expect(() => obsoletePreviewTags(refs, 'PR #1', 'versions-support-v2.0.2')).toThrow('not owned by this PR');
    });

    const head = 'a'.repeat(40);
    test.each([
        ['open', 'main', head, 'update'],
        ['open', 'main', 'b'.repeat(40), 'skip'],
        ['open', 'main', '', 'skip'],
        ['open', 'develop', head, 'skip'],
        ['open', '', head, 'skip'],
        ['closed', 'main', head, 'skip']
    ])('publication for state %s, base %s and verified commit %s chooses %s', (state, base, verified, action) => {
        expect(previewAction('publish', state, base, head, verified)).toBe(action);
    });

    test.each([
        ['open', 'main', 'skip'],
        ['open', 'develop', 'remove'],
        ['open', '', 'skip'],
        ['closed', 'main', 'remove'],
        ['closed', 'develop', 'remove']
    ])('cleanup for state %s and base %s chooses %s', (state, base, action) => {
        expect(previewAction('cleanup', state, base, head, head)).toBe(action);
    });
});
