import { createHash } from 'node:crypto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { GitHub, type Release } from './github-release.ts';
import * as archives from './release-archives.ts';
import { confirmStable } from './stable-confirm.ts';
import type { StablePlan } from './stable-release.ts';

const plan: StablePlan = {
    repository: 'example/repo',
    number: 10,
    labels: [],
    ref: 'feature/example',
    head: 'a'.repeat(40),
    after: 'b'.repeat(40),
    tools: 'c'.repeat(40),
    latest: '1.1.2',
    previous: { version: '1.1.2', sha: 'd'.repeat(40), id: 30 },
    version: '1.1.3',
    notes: '## Русский\n\n### Hub\n- Исправление\n\n## English\n\n### Hub\n- Fix',
    published: false
};
const files = new Map(
    ['core', 'logger-core', 'logger', 'agents-router', 'openai-hub', 'proxy-provider', 'workspace-manager'].map(name => [
        `dsh-${name}.tgz`,
        Buffer.from(name)
    ])
);

function fixture() {
    const release: Release = {
        id: 31,
        name: plan.version,
        tag_name: plan.version,
        target_commitish: 'main',
        draft: false,
        prerelease: false,
        body: plan.notes,
        published_at: '2026-01-01T00:00:01Z',
        assets: [...files].map(([name, bytes], i) => ({
            created_at: '2026-01-01T00:00:00Z',
            id: i + 1,
            name,
            state: 'uploaded',
            digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`
        }))
    };
    const tag = { ref: `refs/tags/${plan.version}`, object: { type: 'commit', sha: plan.after } };
    const state = { main: plan.tools, fault: '', downloaded: [] as number[], links: [] as string[], tags: [tag] };
    const api = new GitHub(plan.repository, 'fixture', async (url, init) => {
        expect(init?.method ?? 'GET').toBe('GET');
        const { hostname, pathname } = new URL(String(url));
        if (hostname === 'github.com') {
            expect(new Headers(init?.headers).has('authorization')).toBe(false);
            for (const [name, bytes] of files) {
                if (pathname !== `/example/repo/releases/download/1.1.3/${name}`) continue;
                state.links.push(name);
                if (state.links.length === 7 && state.fault === 'stale') return new Response('старый файл');
                if (state.links.length === 7 && state.fault === 'unavailable') break;
                return new Response(new Uint8Array(bytes));
            }
            return new Response(null, { status: 404 });
        }
        const path = pathname.slice(`/repos/${plan.repository}/`.length);
        if (path === 'git/ref/heads/main') return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: state.main } });
        if (path === `git/matching-refs/tags/${plan.version}`) return Response.json(state.tags);
        if (path === `git/ref/tags/${plan.version}`) return Response.json(tag);
        if (path === 'releases/latest') return Response.json(release);
        if (path === 'releases') return Response.json([release]);
        if (path === 'releases/31/assets') return Response.json(release.assets);
        for (const asset of release.assets) {
            if (path !== `releases/assets/${asset.id}`) continue;
            state.downloaded.push(asset.id);
            if (asset.id === 7) {
                if (state.fault === 'disappear') return new Response(null, { status: 404 });
                if (state.fault === 'corrupt') return new Response('не тот архив');
                if (state.fault === 'retag') state.tags = [];
                if (state.fault === 'replace') release.assets.pop();
                if (state.fault === 'edit') release.body = '';
            }
            return new Response(new Uint8Array(files.get(asset.name) ?? Buffer.alloc(0)));
        }
        throw new Error(`Неожиданный запрос: ${path}`);
    });
    const validation = vi.spyOn(archives, 'checkedSourceArchives').mockImplementation(async input => {
        expect(input).toEqual(files);
        return files;
    });
    return {
        tag,
        release,
        state,
        validation,
        confirm: () => confirmStable(api, plan, 31, files),
        retry: () => confirmStable(api, { ...plan, published: true, latest: plan.version }, 31)
    };
}

afterEach(() => vi.restoreAllMocks());

describe('Подтверждение выпуска до очистки', () => {
    test('скачивает все семь файлов даже при наличии digest и сверяет с манифестами слияния', async () => {
        const { confirm, state, validation } = fixture();
        await confirm();
        expect(state.downloaded).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(state.links).toEqual([...files.keys()]);
        expect(validation).toHaveBeenCalledWith(files, '1.1.3', plan.after, process.cwd());
    });
    test.each(['late', 'missing', 'invalid', 'unpublished'])('при повторе требует загрузку в черновик: %s', async fault => {
        const { release, retry } = fixture();
        const [asset] = release.assets;
        if (!asset) throw new Error('Нет архива в примере');
        if (fault === 'missing') delete asset.created_at;
        if (fault === 'late') asset.created_at = '2026-01-01T00:00:02Z';
        if (fault === 'invalid') asset.created_at = 'нет даты';
        if (fault === 'unpublished') release.published_at = null;
        await expect(retry()).rejects.toThrow(/время загрузки/);
    });
    test.each(['disappear', 'corrupt', 'retag', 'replace', 'edit', 'unavailable', 'stale'])(
        'ошибка при последней загрузке: %s',
        async fault => {
            const { confirm, state } = fixture();
            state.fault = fault;
            await expect(confirm()).rejects.toThrow();
            expect(state.downloaded).toHaveLength(7);
        }
    );
    test.each(['draft', 'tag', 'alias', 'branch', 'body', 'digest', 'id', 'duplicate'])(
        'отвергает неподтверждённое состояние: %s',
        async fault => {
            const { confirm, release, state, tag } = fixture();
            const [asset] = release.assets;
            if (!asset) throw new Error('Нет архива в примере');
            if (fault === 'draft') release.draft = true;
            if (fault === 'tag') tag.object.sha = plan.tools;
            if (fault === 'alias') tag.object.type = 'tag';
            if (fault === 'branch') state.main = plan.after;
            if (fault === 'body') release.body = 'подмена';
            if (fault === 'digest') asset.digest = 'sha256:wrong';
            if (fault === 'id') release.id++;
            if (fault === 'duplicate') release.assets.push({ ...asset, id: 8 });
            await expect(confirm()).rejects.toThrow();
        }
    );
});
