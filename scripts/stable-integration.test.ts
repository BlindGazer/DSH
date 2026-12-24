import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { create } from 'tar';
import { describe, expect, test } from 'vitest';
import { GitHub, type Release } from './github-release.ts';
import { register, selectRelease } from './release-queue.ts';
import { publishStable, releaseQueue } from './stable.ts';
import { checkPlan, type MergeEvent } from './stable-release.ts';
import { createTemporary } from './temporary.ts';

const fragment = (label: string) => `## Русский\n\n### Hub\n- RU ${label}\n\n## English\n\n### Hub\n- EN ${label}`;
const version = '1.2.0';
const repository = 'example/repo';

function history(cwd: string, method: string) {
    const git = (...args: string[]) =>
        execFileSync(
            'git',
            [
                '-c',
                'core.autocrlf=false',
                '-c',
                'user.name=Test',
                '-c',
                'user.email=test@example.invalid',
                '-c',
                'commit.gpgSign=false',
                ...args
            ],
            { cwd, encoding: 'utf8', stdio: 'pipe' }
        ).trim();
    git('init', '-q', '--template=', '-b', 'main');
    const pkg = join(cwd, 'packages/dsh-core');
    mkdirSync(pkg, { recursive: true });
    mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
    const main = './lib/index.js',
        types = './lib/index.d.ts';
    const manifest = { name: '@kalex/dsh-core', version: '8.2.0', main, types, exports: { '.': { types, default: main } } };
    writeFileSync(join(cwd, 'package.json'), '{"version":"8.2.0"}');
    writeFileSync(join(pkg, 'package.json'), JSON.stringify(manifest));
    const add = (label: string) => {
        writeFileSync(join(cwd, `docs/changes/${label}.md`), fragment(label));
        git('add', 'docs', 'packages', 'package.json');
        git('commit', '-qm', 'do not infer release type or owner');
        return git('rev-parse', 'HEAD');
    };
    mkdirSync(join(cwd, '.github/workflows'), { recursive: true });
    writeFileSync(join(cwd, '.github/workflows/ci.yml'), 'name: original');
    git('add', '.github');
    add('old');
    git('checkout', '-qb', 'feature/test');
    add('a');
    const source = add('b');
    git('checkout', '-q', 'main');
    const before = add('other');
    if (method === 'rebase') {
        git('checkout', '-qb', 'replay', before);
        git('cherry-pick', `${source}~2..${source}`);
        git('checkout', '-q', 'main');
        git('merge', '--ff-only', 'replay');
    } else if (method === 'squash') {
        git('merge', '--squash', 'feature/test');
        git('commit', '-qm', 'squashed');
    } else git('merge', '--no-ff', '-m', 'combined', 'feature/test');
    const after = git('rev-parse', 'HEAD');
    return { git, before, after, source };
}

describe('Выпуск по истории обновления main', () => {
    test.each(['merge', 'squash', 'rebase'])(
        '%s: один владелец, один снимок, неизменные ветки и повтор без записи',
        async strategy => {
            using tmp = createTemporary('tests');
            const { git, before, after, source } = history(tmp.path, strategy);
            const heads = git('show-ref', '--heads');
            const event: MergeEvent = { number: 12, repository, after, labels: [{ name: 'release:minor' }] };
            const pr = {
                number: 12,
                state: 'closed',
                merged: true,
                merged_at: '2026-01-01T00:00:00Z',
                head: { sha: source },
                base: { ref: 'main', sha: after, repo: { full_name: repository } },
                merge_commit_sha: after
            };
            const activity = { id: 1, before, after, ref: 'refs/heads/main', activity_type: 'push' };
            let tag = '';
            let draft: Release | undefined;
            const writes: string[] = [];
            let tip = after;
            let competing = false;
            const api = new GitHub(repository, 'fixture', async (url, init) => {
                const { pathname, searchParams } = new URL(String(url));
                const path = pathname.slice(`/repos/${repository}`.length);
                const method = init?.method;
                const data = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
                if (method !== 'GET') writes.push(`${method} ${path}`);
                if (!path) return Response.json({ full_name: repository, default_branch: 'main' });
                if (path === '/git/ref/heads/main') return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: tip } });
                if (path === '/activity') return Response.json(tip === before ? [] : [activity]);
                if (path === `/commits/${after}/pulls`) return Response.json([pr]);
                if (path === '/pulls/12') return Response.json(pr);
                if (path === '/releases/latest' && competing && draft?.assets.length)
                    return Response.json({ tag_name: '9.0.0', draft: false, prerelease: false });
                if (path === '/git/ref/tags/9.0.0')
                    return Response.json({ ref: 'refs/tags/9.0.0', object: { type: 'commit', sha: after } });
                if (path === '/releases/latest')
                    return Response.json(draft && !draft.draft ? draft : { tag_name: '1.1.2', draft: false, prerelease: false });
                if (path === '/git/ref/tags/1.1.2')
                    return Response.json({ ref: 'refs/tags/1.1.2', object: { type: 'commit', sha: before } });
                if (path === `/git/ref/tags/${version}`)
                    return Response.json({ ref: `refs/tags/${version}`, object: { type: 'tag', sha: tag } });
                if (path === `/git/matching-refs/tags/${version}`)
                    return Response.json(tag ? [{ ref: `refs/tags/${version}`, object: { type: 'tag', sha: tag } }] : []);
                if (path === `/git/tags/${tag}`)
                    return Response.json({
                        tag: version,
                        sha: tag,
                        message: git('cat-file', 'tag', tag).split('\n\n')[1],
                        object: { type: 'commit', sha: git('rev-parse', `${tag}^{commit}`) }
                    });
                if (path === '/releases' && method === 'GET') return Response.json(draft ? [draft] : []);
                if (path === '/releases' && method === 'POST') {
                    draft = { ...data, id: 55, assets: [] };
                    return Response.json(draft);
                }
                if (draft && path === '/releases/55/assets') {
                    if (method === 'GET') return Response.json(draft.assets);
                    const asset = {
                        id: 88,
                        name: String(searchParams.get('name')),
                        state: 'uploaded',
                        digest: `sha256:${createHash('sha256')
                            .update(new Uint8Array(await new Response(init?.body).arrayBuffer()))
                            .digest('hex')}`
                    };
                    draft.assets.push(asset);
                    return Response.json(asset);
                }
                if (draft && path === '/releases/55' && method === 'PATCH') return Response.json(Object.assign(draft, data));
                throw new Error(`Неожиданный запрос ${method} ${path}`);
            });
            const records = new Map<string, unknown>();
            const ledger = {
                async read() {
                    return structuredClone(records);
                },
                async append(key: string, value: unknown) {
                    if (!records.has(key)) records.set(key, structuredClone(value));
                    return structuredClone(records.get(key));
                }
            };
            const queue = () => releaseQueue(api, before, ledger, tmp.path);
            const deliver = async (input: MergeEvent) => register(await queue(), input);
            const next = async () => selectRelease(await queue());
            tip = before;
            await expect(deliver(event)).rejects.toThrow(/main/);
            tip = after;
            expect(await deliver(event)).toBe(false);
            activity.activity_type = 'pr_merge';
            for (const number of [9, 10, 11]) expect(await deliver({ ...event, number })).toBe(false);
            expect(records.size).toBe(0);
            await deliver({ ...event, labels: [{ name: 'release:skip' }] });
            expect(await next()).toBeUndefined();
            expect([...records.keys()]).toEqual(['event:12']);
            records.clear();
            await deliver(event);
            const plan = (await next())?.plan;
            if (!plan) throw new Error('Не назначена версия');
            await deliver({ ...event, labels: [{ name: 'release:major' }] });
            expect((await next())?.plan).toEqual(plan);
            expect(plan.version).toBe(version);
            const { notes } = checkPlan(plan, tmp.path);
            expect(notes).toBe('## Русский\n\n### Hub\n- RU a\n- RU b\n\n## English\n\n### Hub\n- EN a\n- EN b');
            expect(git('rev-list', '--parents', '-1', plan.snapshot)).toBe(`${plan.snapshot} ${after}`);
            expect(git('diff', '--name-only', after, plan.snapshot)).toBe('package.json\npackages/dsh-core/package.json');
            const dir = join(tmp.path, 'archives');
            mkdirSync(dir);
            const createTag = (oid: string, name: string) => {
                expect(name).toBe(version);
                writes.push('tag');
                tag = oid;
            };
            const publish = () => publishStable(api, plan, dir, createTag, ledger, tmp.path);
            await expect(publish()).rejects.toThrow();
            expect(writes).toEqual([]);
            const pkg = join(tmp.path, 'pack');
            mkdirSync(join(pkg, 'lib'), { recursive: true });
            writeFileSync(join(pkg, 'package.json'), git('show', `${plan.snapshot}:packages/dsh-core/package.json`));
            writeFileSync(join(pkg, 'lib/index.js'), 'export {};');
            writeFileSync(join(pkg, 'lib/index.d.ts'), 'export {};');
            await create({ file: join(dir, 'dsh-core.tgz'), cwd: pkg, prefix: 'package', gzip: true }, [
                'package.json',
                'lib/index.js',
                'lib/index.d.ts'
            ]);
            if (strategy === 'merge') {
                writeFileSync(join(tmp.path, '.github/workflows/ci.yml'), 'name: updated');
                git('add', '.github');
                tip = git('commit-tree', git('write-tree'), '-p', after, '-m', 'new workflows');
                git('restore', '--staged', '--worktree', '.github');
                await expect(publish()).rejects.toThrow(/Workflows/);
                expect(writes).toEqual([]);
                tip = after;
            }
            if (strategy === 'squash') {
                competing = true;
                await expect(publish()).rejects.toThrow(/предыдущий/);
                expect(writes).not.toContain('PATCH /releases/55');
                competing = false;
            }
            if (strategy === 'rebase') {
                await expect(
                    publishStable(
                        api,
                        plan,
                        dir,
                        (oid, name) => {
                            createTag(oid, name);
                            throw new Error('Сбой после создания тега');
                        },
                        ledger,
                        tmp.path
                    )
                ).rejects.toThrow(/Сбой/);
                expect(writes).toEqual(['tag']);
            }
            expect((await next())?.plan).toEqual(plan);
            await publish();
            expect(records.get('done:12')).toBe(55);
            expect(await next()).toBeUndefined();
            expect(writes).toEqual(['tag', 'POST /releases', 'POST /releases/55/assets', 'PATCH /releases/55']);
            expect(draft).toMatchObject({ draft: false, body: notes, target_commitish: plan.snapshot });
            expect(git('show-ref', '--heads')).toBe(heads);
            expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
            expect(git('rev-parse', `${tag}^{commit}`)).toBe(plan.snapshot);
        },
        45000
    );
});
