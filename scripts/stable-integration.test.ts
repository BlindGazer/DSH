import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { create } from 'tar';
import { assert, describe, expect, test, vi } from 'vitest';
import { GitHub, type Release } from './github-release.ts';
import * as summary from './release-summary.ts';
import { runStable } from './stable.ts';
import { confirmedStable, type MergeEvent, planStable } from './stable-release.ts';
import { createTemporary } from './temporary.ts';

const fragment = (label: string) => `## Русский\n\n### Hub\n- RU ${label}\n\n## English\n\n### Hub\n- EN ${label}`;
const repository = 'example/repo';
const packages = ['dsh-core', 'dsh-logger-core'];
const main = './lib/index.js';
const types = './lib/index.d.ts';
const manifest = (name: string, version: string) =>
    JSON.stringify({ name: `@kalex/${name}`, version, main, types, exports: { '.': { types, default: main } } });

function history(cwd: string, method: string, version: string) {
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
    function changeVersion(source: string) {
        writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: source }));
        for (const name of packages) {
            mkdirSync(join(cwd, 'packages', name), { recursive: true });
            writeFileSync(join(cwd, 'packages', name, 'package.json'), manifest(name, source));
        }
    }
    changeVersion('1.1.2');
    mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
    mkdirSync(join(cwd, 'scripts'));
    writeFileSync(join(cwd, 'scripts/pr-changes.ts'), 'throw new Error()');
    const add = (label?: string) => {
        if (label) {
            writeFileSync(join(cwd, `docs/changes/${label}.md`), fragment(label));
            writeFileSync(join(cwd, `packages/dsh-core/${label}.ts`), 'throw new Error()');
        }
        git('add', 'docs', 'packages', 'scripts', 'package.json');
        git('commit', '-qm', 'do not infer release type or owner');
        return git('rev-parse', 'HEAD');
    };
    add('old');
    git('checkout', '-qb', 'feature/test');
    add('a');
    changeVersion(version);
    const source = add('b');
    git('checkout', '-q', 'main');
    const anchor = add('other');
    writeFileSync(join(cwd, 'scripts/pr-context.ts'), 'throw new Error()');
    const before = add();
    if (method === 'rebase') {
        git('cherry-pick', `${source}~2..${source}`);
    } else if (method === 'squash') {
        git('merge', '--squash', 'feature/test');
        git('commit', '-qm', 'squashed');
    } else git('merge', '--no-ff', '-m', 'combined', 'feature/test');
    const after = git('rev-parse', 'HEAD');
    changeVersion('1.2.0');
    const second = add(method === 'version' ? undefined : 'next');
    return { git, before, after, source, second, anchor };
}

async function pack(cwd: string, version: string, empty = false) {
    const dir = join(cwd, version, 'stable-archives');
    mkdirSync(dir, { recursive: true });
    const pkg = join(cwd, 'pack');
    mkdirSync(join(pkg, 'lib'), { recursive: true });
    writeFileSync(join(pkg, 'lib/index.js'), empty ? '' : 'export {};');
    writeFileSync(join(pkg, 'lib/index.d.ts'), 'export {};');
    for (const name of packages) {
        writeFileSync(join(pkg, 'package.json'), manifest(name, version));
        await create({ file: join(dir, `${name}.tgz`), cwd: pkg, prefix: 'package', gzip: true }, [
            'package.json',
            'lib/index.js',
            'lib/index.d.ts'
        ]);
    }
    return dir;
}

function model(cwd: string, strategy = 'merge', sourceNumber = '1.1.3') {
    const { git, before, after, source, second, anchor } = history(cwd, strategy, sourceNumber);
    const first: MergeEvent = {
        repository,
        after,
        number: 10,
        labels: [],
        ref: 'feature/example-10',
        head: source
    };
    const next: MergeEvent = {
        repository,
        after: second,
        number: 11,
        labels: [{ name: 'release:major' }],
        ref: 'bugfix/example-11',
        head: second
    };
    const pulls = [first, next].map(event => ({
        number: event.number,
        state: 'closed',
        merged: true,
        merged_at: '2026-01-01T00:00:00Z',
        head: { sha: event.head, ref: event.ref, repo: { full_name: repository } },
        base: { ref: 'main', sha: second, repo: { full_name: repository } },
        merge_commit_sha: event.after,
        labels: event.labels
    }));
    const activity = {
        id: 1,
        before,
        after,
        ref: 'refs/heads/main',
        activity_type: 'pr_merge'
    };
    const rows = [{ ...activity, id: 2, before: after, after: second }, activity, { ...activity, id: 3, before: anchor, after: before }];
    const events: {
        id: number;
        event: string;
        commit_id?: string;
        label?: { name: string };
    }[] = [{ id: 2, event: 'merged', commit_id: after }];
    const tags = new Map([['1.1.2', anchor]]);
    const legacy: Release = {
        id: 4,
        tag_name: '1.1.2',
        name: 'Legacy',
        target_commitish: 'main',
        assets: [],
        body: null,
        draft: false,
        prerelease: false
    };
    const releases: Release[] = [];
    const bytes = new Map<number, Buffer>();
    const writes: string[] = [];
    const state = { latest: '1.1.2', tip: second, failure: '', cleanups: 0, links: [] as string[] };
    const api = new GitHub(repository, 'fixture', async (url, init) => {
        const { hostname, pathname, searchParams } = new URL(String(url));
        if (hostname === 'github.com') {
            expect(new Headers(init?.headers).has('authorization')).toBe(false);
            for (const release of releases) {
                if (release.draft) continue;
                for (const asset of release.assets) {
                    if (pathname !== `/${repository}/releases/download/${release.tag_name}/${asset.name}`) continue;
                    state.links.push(asset.name);
                    if (state.failure === 'download') return new Response(null, { status: 503 });
                    const data = bytes.get(asset.id);
                    if (data) return new Response(new Uint8Array(data));
                }
            }
            return new Response(null, { status: 404 });
        }
        const path = pathname.slice(`/repos/${repository}/`.length);
        const method = init?.method ?? 'GET';
        const data = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        if (method !== 'GET') {
            writes.push(`${method} ${path}`);
            if (path === state.failure || searchParams.get('name') === state.failure) return new Response(null, { status: 503 });
        }
        if (path === 'git/ref/heads/main') return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: state.tip } });
        if (path === 'activity') return Response.json(rows);
        if (path === 'issues/10/events') return Response.json(events);
        if (path === 'issues/11/events') return Response.json([{ id: 5, event: 'merged', commit_id: second }]);
        for (const pr of pulls) {
            if (path === `commits/${pr.merge_commit_sha}/pulls`) return Response.json([pr]);
            if (path === `pulls/${pr.number}`) return Response.json(pr);
            if (path === `git/matching-refs/tags/example-${pr.number}` || path === `git/matching-refs/tags/pr-${pr.number}`) {
                state.cleanups++;
                if (state.failure === 'cleanup') throw new Error('Ошибка удаления');
                return Response.json([]);
            }
        }
        if (path === 'tags') return Response.json([...tags].map(([name, sha]) => ({ name, commit: { sha } })));
        if (path === 'releases/latest') return Response.json({ tag_name: state.latest, draft: false, prerelease: false });
        if (path === 'git/refs' && method === 'POST') {
            expect(data.ref).toMatch(/^refs\/tags\/\d+\.\d+\.\d+$/);
            const version = data.ref.slice('refs/tags/'.length);
            expect(tags.has(version)).toBe(false);
            tags.set(version, data.sha);
            return Response.json({});
        }
        for (const [name, sha] of tags) {
            const tag = { ref: `refs/tags/${name}`, object: { type: 'commit', sha } };
            if (path === `git/ref/tags/${name}`) return Response.json(tag);
            if (path === `git/matching-refs/tags/${name}`) return Response.json([tag]);
        }
        if (path.startsWith('git/matching-refs/tags/')) return Response.json([]);
        if (path === 'releases' && method === 'GET') return Response.json([...releases, legacy]);
        if (path === 'releases' && method === 'POST') {
            const release: Release = { ...data, id: 55 + releases.length, assets: [] };
            releases.push(release);
            return Response.json(release);
        }
        for (const release of releases) {
            if (path === `releases/${release.id}/assets`) {
                if (method === 'GET') return Response.json(release.assets);
                const content = Buffer.from(await new Response(init?.body).arrayBuffer());
                const id = bytes.size + 1;
                const asset = {
                    id,
                    name: String(searchParams.get('name')),
                    state: 'uploaded',
                    created_at: '2026-01-01T00:00:01Z',
                    digest: `sha256:${createHash('sha256').update(content).digest('hex')}`
                };
                bytes.set(id, content);
                release.assets.push(asset);
                return Response.json(asset);
            }
            if (path === `releases/${release.id}` && method === 'PATCH') {
                expect(tags.get(release.tag_name)).toBe(release.target_commitish);
                expect(data.make_latest).toBe('true');
                state.latest = release.tag_name;
                release.draft = false;
                release.published_at = '2026-01-01T00:00:02Z';
                return Response.json(release);
            }
        }
        for (const [id, content] of bytes) {
            if (path === `releases/assets/${id}`)
                return state.failure === 'download' ? new Response(null, { status: 503 }) : new Response(new Uint8Array(content));
        }
        throw new Error(`Неожиданный запрос ${method} ${path}`);
    });
    const plan = (event = first, stage: 'plan' | 'publish' = 'publish') => planStable(api, event, second, cwd, stage);
    const start = async (event = first) => {
        const output = join(cwd, 'outputs');
        const read = () =>
            Object.fromEntries(
                readFileSync(output, 'utf8')
                    .trim()
                    .split('\n')
                    .map(line => line.split('='))
            );
        writeFileSync(output, '');
        await runStable(api, event, 'select', { GITHUB_OUTPUT: output }, cwd);
        expect(read()).toEqual({ project: 'true' });
        writeFileSync(output, '');
        await runStable(api, event, 'plan', { GITHUB_OUTPUT: output }, cwd);
        const result = read();
        assert(result.version);
        const target = { TOOLS: result.tools, VERSION: result.version, MERGE_SHA: result.sha, RELEASE_ID: result.release_id };
        if (result.published === 'true') return target;
        writeFileSync(output, '');
        await runStable(api, event, 'publish', { ...target, GITHUB_OUTPUT: output, RUNNER_TEMP: join(cwd, result.version) }, cwd);
        return { ...target, RELEASE_ID: read().release_id };
    };
    const finish = (target: NodeJS.ProcessEnv, event = first) => runStable(api, event, 'cleanup', target, cwd);
    const run = async (event = first) => finish(await start(event), event);
    return {
        api,
        confirmed: () => confirmedStable(api, second, cwd),
        rows,
        anchor,
        first,
        next,
        git,
        before,
        after,
        second,
        state,
        tags,
        releases,
        bytes,
        writes,
        activity,
        events,
        pulls,
        plan,
        start,
        finish,
        run
    };
}

describe('Стабильный выпуск по фактическим данным GitHub', () => {
    test('раздельные задания сверяют выпуск перед очисткой, повтор не запускает публикацию', async () => {
        using tmp = createTemporary('tests');
        using report = vi.spyOn(summary, 'report').mockImplementation(() => {});
        const { state, releases, after, second, writes, start, finish, run } = model(tmp.path);
        await pack(tmp.path, '1.1.3');
        const target = await start();
        expect(target).toEqual({ TOOLS: second, MERGE_SHA: after, VERSION: '1.1.3', RELEASE_ID: '55' });
        expect(report).toHaveBeenCalledWith(expect.stringContaining('выбрана версия `1.1.3`'));
        expect(report).toHaveBeenCalledWith(
            expect.stringContaining('При сбое обязательной проверки публикация и очистка этого запроса не запускаются')
        );
        expect(state.links).toEqual([]);
        expect(state.cleanups).toBe(0);
        writes.length = 0;
        const [release] = releases;
        assert(release);
        release.id = 56;
        await expect(finish(target)).rejects.toThrow(/изменилось/);
        release.id = 55;
        release.body = 'Описание изменено администратором';
        await expect(finish({ ...target, RELEASE_ID: '' })).rejects.toThrow(/очистки/);
        await expect(finish({ ...target, TOOLS: after })).rejects.toThrow(/изменилось/);
        state.failure = 'download';
        await expect(finish(target)).rejects.toThrow(/503/);
        expect(state.cleanups).toBe(0);
        state.failure = '';
        state.links.length = 0;
        report.mockClear();
        await run();
        expect(state.links).toEqual(release.assets.map(asset => asset.name));
        expect(report).toHaveBeenCalledWith(expect.stringContaining('уже опубликована'));
        expect(report).toHaveBeenCalledWith(expect.stringContaining('доступность всех архивов (2)'));
        expect(report).not.toHaveBeenCalledWith(expect.stringContaining('публикуем архивы'));
        expect(state.cleanups).toBeGreaterThan(0);
        expect(writes).toEqual([]);
    }, 45000);

    test.each(['merge', 'squash', 'rebase'])(
        '%s: один прямой тег, неизменные ветки и точные границы заметок',
        async strategy => {
            using tmp = createTemporary('tests');
            const { first, git, after, state, tags, releases, writes, activity, plan, run } = model(tmp.path, strategy);
            const heads = git('show-ref', '--heads');
            activity.activity_type = 'push';
            expect(await plan()).toBeUndefined();
            activity.activity_type = 'pr_merge';
            expect(await plan({ ...first, number: 12 })).toBeUndefined();
            expect(await plan({ ...first, labels: [{ name: 'release:skip' }] })).toBeUndefined();
            expect(writes).toEqual([]);
            await pack(tmp.path, '1.1.3');
            await run();
            expect(state.latest).toBe('1.1.3');
            expect(state.links).toEqual(releases[0]?.assets.map(asset => asset.name));
            expect(tags.get('1.1.3')).toBe(after);
            expect(releases).toMatchObject([
                {
                    target_commitish: after,
                    name: '1.1.3',
                    draft: false,
                    body: '## Русский\n\n### Hub\n- RU a\n- RU b\n\n## English\n\n### Hub\n- EN a\n- EN b'
                }
            ]);
            expect(git('show-ref', '--heads')).toBe(heads);
            expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
            expect(writes).toEqual([
                'POST releases',
                'POST releases/55/assets',
                'POST releases/55/assets',
                'POST git/refs',
                'PATCH releases/55'
            ]);
        },
        45000
    );

    test('сбои до сборки, при загрузке, после тега и при очистке: продолжает с достигнутого этапа', async () => {
        using tmp = createTemporary('tests');
        const { state, after, tags, writes, releases, run, plan } = model(tmp.path);
        await expect(run()).rejects.toThrow();
        expect(writes).toEqual([]);
        await pack(tmp.path, '1.1.3');
        state.failure = 'dsh-logger-core.tgz';
        await expect(run()).rejects.toThrow(/503/);
        expect(releases[0]?.draft).toBe(true);
        expect(releases[0]?.assets).toHaveLength(1);
        expect(tags.has('1.1.3')).toBe(false);
        state.failure = 'releases/55';
        await expect(run()).rejects.toThrow(/503/);
        expect(tags.get('1.1.3')).toBe(after);
        expect(releases[0]?.assets).toHaveLength(2);
        const hidden = releases.pop();
        assert(hidden);
        expect(await plan(undefined, 'plan')).toMatchObject({ version: '1.1.3', published: false });
        await expect(plan()).rejects.toThrow(/тег/);
        releases.push(hidden);
        state.failure = 'download';
        await expect(run()).rejects.toThrow(/503/);
        expect(state.latest).toBe('1.1.3');
        expect(state.cleanups).toBe(0);
        writes.length = 0;
        state.failure = 'cleanup';
        await expect(run()).rejects.toThrow(/удаления/);
        state.failure = '';
        await run();
        expect(state.cleanups).toBeGreaterThan(1);
        expect(writes).toEqual([]);
        expect(releases).toHaveLength(1);
        expect(tags.has('1.1.4')).toBe(false);
    }, 45000);

    test('при повторе не удаляет предварительный выпуск после подмены архива с верным digest', async () => {
        using tmp = createTemporary('tests');
        const { state, releases, bytes, writes, run } = model(tmp.path);
        await pack(tmp.path, '1.1.3');
        state.failure = 'download';
        await expect(run()).rejects.toThrow(/503/);
        state.failure = '';
        writes.length = 0;
        const asset = releases[0]?.assets[0];
        assert(asset);
        asset.created_at = '2026-01-01T00:00:03Z';
        await expect(run()).rejects.toThrow(/время загрузки/);
        asset.created_at = '2026-01-01T00:00:02Z';
        const replaced = readFileSync(join(await pack(tmp.path, '1.1.3', true), asset.name));
        bytes.set(asset.id, replaced);
        asset.digest = `sha256:${createHash('sha256').update(replaced).digest('hex')}`;
        await expect(run()).rejects.toThrow('empty lib/index.js');
        expect(state.cleanups).toBe(0);
        expect(writes).toEqual([]);
    }, 45000);

    test('при проверке порядка учитывает пропуск на момент слияния, а не текущие метки', async () => {
        using tmp = createTemporary('tests');
        const { next, events, pulls, plan, writes } = model(tmp.path);
        const prior = pulls[0];
        assert(prior);
        const label = { name: 'Release:Skip' };
        prior.labels = [label];
        events.push({ id: 3, event: 'labeled', label });
        await expect(plan(next)).rejects.toThrow(/PR #10/);
        prior.labels = [];
        events.pop();
        events.unshift({ id: 1, event: 'labeled', label });
        events.push({ id: 3, event: 'unlabeled', label });
        await expect(plan(next)).resolves.toMatchObject({ version: '1.2.0' });
        events[0] = { id: 1, event: 'unlabeled', label };
        await expect(plan(next)).rejects.toThrow(/история меток/);
        events.splice(1, 1);
        await expect(plan(next)).rejects.toThrow(/история меток/);
        expect(writes).toEqual([]);
    }, 45000);

    test('не пропускает потерю отложенной заметки при прямом обновлении main', async () => {
        using tmp = createTemporary('tests');
        const { rows, activity, next, git, plan, writes } = model(tmp.path, 'version', '1.1.2');
        git('read-tree', activity.after);
        git('update-index', '--force-remove', 'docs/changes/a.md');
        const changed = git('commit-tree', git('write-tree'), '-p', activity.after, '-m', 'removed note');
        const latest = rows[0];
        assert(latest);
        latest.before = changed;
        rows.splice(1, 0, { ...activity, id: 4, activity_type: 'push', before: activity.after, after: changed });
        await expect(plan(next)).rejects.toThrow(/историческую заметку/);
        expect(writes).toEqual([]);
    });

    test('предупреждает без повышения, выпускает накопленные заметки только версиями и не трогает прежнее слияние при повторе', async () => {
        using tmp = createTemporary('tests');
        using report = vi.spyOn(summary, 'report').mockImplementation(() => {});
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const { api, first, next, plan, run, confirmed, anchor, second, releases, writes, state } = model(tmp.path, 'version', '1.1.2');
        await expect(confirmed()).resolves.toEqual({
            version: '1.1.2',
            sha: anchor
        });
        const output = join(tmp.path, 'deferred');
        await runStable(api, first, 'plan', { GITHUB_OUTPUT: output }, tmp.path);
        expect(readFileSync(output, 'utf8')).toBe(`tools=${second}\n`);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('::warning::'));
        expect(report).toHaveBeenCalledWith(expect.stringContaining('предварительный выпуск сохранён'));
        expect(writes).toEqual([]);
        expect(state.cleanups).toBe(0);
        await pack(tmp.path, '1.2.0');
        await run(next);
        expect(releases[0]?.body).toBe('## Русский\n\n### Hub\n- RU a\n- RU b\n\n## English\n\n### Hub\n- EN a\n- EN b');
        await expect(confirmed()).resolves.toEqual({
            version: '1.2.0',
            sha: second
        });
        writes.length = 0;
        const cleanups = state.cleanups;
        await expect(plan()).resolves.toBeUndefined();
        expect(state.cleanups).toBe(cleanups);
        expect(writes).toEqual([]);
    }, 45000);

    test('не использует последний выпуск как границу до подтверждения его архивов и истории', async () => {
        using tmp = createTemporary('tests');
        const { next, state, writes, rows, run, plan, confirmed } = model(tmp.path);
        await pack(tmp.path, '1.1.3');
        state.failure = 'download';
        await expect(run()).rejects.toThrow(/503/);
        expect(state.latest).toBe('1.1.3');
        writes.length = 0;
        await expect(plan(next)).rejects.toThrow(/503/);
        await expect(confirmed()).rejects.toThrow(/503/);
        state.failure = '';
        rows.pop();
        await expect(plan(next)).rejects.toThrow(/истори/);
        await expect(confirmed()).rejects.toThrow(/истори/);
        expect(state.cleanups).toBe(0);
        expect(writes).toEqual([]);
    }, 45000);

    test('пропускает неподходящие ветки и сторонние копии в истории, но не считает понижение намеренным пропуском', async () => {
        using tmp = createTemporary('tests');
        const { next, pulls, plan, writes } = model(tmp.path, 'squash', '1.0.9');
        const prior = pulls[0];
        assert(prior);
        await expect(plan()).rejects.toThrow(/ниже/);
        await expect(plan(next)).rejects.toThrow(/PR #10/);
        prior.head.repo.full_name = 'fork/repo';
        await expect(plan(next)).resolves.toMatchObject({ version: '1.2.0' });
        prior.head.repo.full_name = repository;
        prior.head.ref = 'pipeline/checks';
        await expect(plan(next)).resolves.toMatchObject({ version: '1.2.0' });
        expect(writes).toEqual([]);
    }, 45000);

    test('при двух близких слияниях не обходит первое, а повтор первого не меняет второй выпуск', async () => {
        using tmp = createTemporary('tests');
        const { next, after, second, state, tags, writes, run, plan, releases, confirmed } = model(tmp.path);
        await expect(plan(next)).rejects.toThrow(/PR #10/);
        await pack(tmp.path, '1.1.3');
        await pack(tmp.path, '1.2.0');
        await run();
        await run(next);
        expect(releases[1]?.body).toBe(fragment('next'));
        await expect(confirmed()).resolves.toEqual({
            version: '1.2.0',
            sha: second
        });
        writes.length = 0;
        await run();
        expect(tags.get('1.1.3')).toBe(after);
        expect(tags.get('1.2.0')).toBe(second);
        expect(state.latest).toBe('1.2.0');
        expect(writes).toEqual([]);
    }, 45000);

    test('останавливается при смене main, занятом теге, чужом черновике и неоднозначном выпуске', async () => {
        using tmp = createTemporary('tests');
        const { after, second, before, state, tags, releases, writes, plan, run } = model(tmp.path);
        await pack(tmp.path, '1.1.3');
        state.tip = after;
        await expect(plan()).rejects.toThrow(/main/);
        state.tip = second;
        tags.set('1.1.3', before);
        await expect(plan()).rejects.toThrow(/тег/);
        tags.delete('1.1.3');
        expect(writes).toEqual([]);
        state.failure = 'dsh-core.tgz';
        await expect(run()).rejects.toThrow(/503/);
        const [draft] = releases;
        assert(draft);
        writes.length = 0;
        draft.target_commitish = second;
        await expect(plan()).rejects.toThrow(/Занята/);
        draft.target_commitish = after;
        releases.push({ ...draft, id: 56 });
        await expect(plan()).rejects.toThrow(/Несколько/);
        expect(writes).toEqual([]);
    }, 45000);
});
