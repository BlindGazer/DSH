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
    const state = { main: plan.tools, fault: '', lists: 0, links: [] as string[], apiReads: 0 };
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
        if (path === 'releases/assets/2') {
            state.apiReads++;
            if (state.fault === 'api') return new Response(null, { status: 503 });
            return new Response(state.fault === 'different' ? 'logger-Core' : 'logger-core');
        }
        if (path === 'git/ref/heads/main') return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: state.main } });
        if (path === 'releases/31/assets') {
            state.lists++;
            return Response.json(release.assets);
        }
        throw new Error(`Неожиданный запрос: ${path}`);
    });
    const validation = vi.spyOn(archives, 'checkedSourceArchives').mockImplementation(async input => {
        expect(input).toEqual(files);
        return files;
    });
    return {
        release,
        state,
        validation,
        confirm: () => confirmStable(api, plan, release)
    };
}

afterEach(() => vi.restoreAllMocks());

describe('Подтверждение выпуска до очистки', () => {
    test('скачивает все семь файлов даже при наличии digest и сверяет с манифестами слияния', async () => {
        const { confirm, state, validation } = fixture();
        await confirm();
        expect(state.lists).toBe(1);
        expect(state.apiReads).toBe(0);
        expect(state.links).toEqual([...files.keys()]);
        expect(validation).toHaveBeenCalledWith(files, '1.1.3', plan.after, process.cwd());
    });
    test.each(['null', 'missing'])('сверяет через API только файл без digest: %s', async mode => {
        const { release, state, confirm } = fixture();
        const asset = release.assets[1];
        if (!asset) throw new Error('Нет архива в примере');
        if (mode === 'null') asset.digest = null;
        else Reflect.deleteProperty(asset, 'digest');
        await expect(confirm()).resolves.toBe(files.size);
        expect(state.apiReads).toBe(1);
        expect(state.links).toEqual([...files.keys()]);
    });
    test.each(['different', 'api'])('не подтверждает архив без digest при ошибке сверки: %s', async fault => {
        const { release, state, confirm, validation } = fixture();
        const asset = release.assets[1];
        if (!asset) throw new Error('Нет архива в примере');
        asset.digest = null;
        state.fault = fault;
        await expect(confirm()).rejects.toThrow(fault === 'api' ? /503/ : /отличается от копии/);
        expect(state.apiReads).toBe(1);
        expect(validation).not.toHaveBeenCalled();
    });
    test.each(['late', 'missing', 'invalid', 'unpublished'])('при повторе требует загрузку в черновик: %s', async fault => {
        const { release, confirm } = fixture();
        const [asset] = release.assets;
        if (!asset) throw new Error('Нет архива в примере');
        if (fault === 'missing') delete asset.created_at;
        if (fault === 'late') asset.created_at = '2026-01-01T00:00:02Z';
        if (fault === 'invalid') asset.created_at = 'нет даты';
        if (fault === 'unpublished') release.published_at = null;
        await expect(confirm()).rejects.toThrow(/время загрузки/);
    });
    test.each(['unavailable', 'stale'])('ошибка при последней загрузке: %s', async fault => {
        const { confirm, state } = fixture();
        state.fault = fault;
        await expect(confirm()).rejects.toThrow();
        expect(state.links).toHaveLength(7);
    });
    test.each(['branch', 'digest', 'duplicate', 'starter'])('отвергает неподтверждённое состояние: %s', async fault => {
        const { confirm, release, state } = fixture();
        const [asset] = release.assets;
        if (!asset) throw new Error('Нет архива в примере');
        if (fault === 'starter') asset.state = 'starter';
        if (fault === 'branch') state.main = plan.after;
        if (fault === 'digest') asset.digest = 'sha256:wrong';
        if (fault === 'duplicate') release.assets.push({ ...asset, id: 8 });
        await expect(confirm()).rejects.toThrow();
        expect(state.apiReads).toBe(0);
    });
});
