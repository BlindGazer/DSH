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
    after: 'b'.repeat(40),
    tools: 'c'.repeat(40),
    latest: '1.1.2',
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
        assets: [...files].map(([name, bytes], i) => ({
            id: i + 1,
            name,
            state: 'uploaded',
            digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`
        }))
    };
    const tag = { ref: `refs/tags/${plan.version}`, object: { type: 'commit', sha: plan.after } };
    const state = { main: plan.tools, fault: '', downloaded: [] as number[], tags: [tag] };
    const api = new GitHub(plan.repository, 'fixture', async (url, init) => {
        expect(init?.method ?? 'GET').toBe('GET');
        const path = new URL(String(url)).pathname.slice(`/repos/${plan.repository}/`.length);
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
    return { tag, release, state, validation, confirm: () => confirmStable(api, plan, 31, files) };
}

afterEach(() => vi.restoreAllMocks());

describe('Подтверждение выпуска до очистки', () => {
    test('скачивает все семь файлов даже при наличии digest и сверяет с манифестами слияния', async () => {
        const { confirm, state, validation } = fixture();
        await confirm();
        expect(state.downloaded).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(validation).toHaveBeenCalledWith(files, '1.1.3', plan.after, process.cwd());
    });
    test.each(['disappear', 'corrupt', 'retag', 'replace', 'edit'])('ошибка при последней загрузке: %s', async fault => {
        const { confirm, state } = fixture();
        state.fault = fault;
        await expect(confirm()).rejects.toThrow();
        expect(state.downloaded).toHaveLength(7);
    });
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
