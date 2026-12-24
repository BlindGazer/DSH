import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { GitHub, type Release } from './github-release.ts';
import { confirmStable } from './stable-confirm.ts';
import * as plans from './stable-release.ts';
import * as tags from './stable-tag.ts';

const plan: plans.StablePlan = {
    repository: 'example/repo',
    number: 12,
    labels: [{ name: 'release:minor' }],
    before: 'a'.repeat(40),
    after: 'b'.repeat(40),
    snapshot: 'c'.repeat(40),
    previous: '1.1.2',
    version: '1.2.0'
};
const notes = '## Русский\n\n### Hub\n- Исправление\n\n## English\n\n### Hub\n- Fix';
const files = new Map([
    ['dsh-logger.tgz', Buffer.from('лог')],
    ['dsh-core.tgz', Buffer.from('ядро')]
]);
const hashes = Object.fromEntries([...files].map(([name, bytes]) => [name, createHash('sha256').update(bytes).digest('hex')]));
const proof = tags.releaseProof(plan, files);
const oid = 'd'.repeat(40);

function fixture() {
    // Подменяем только локальный Git. REST, пагинацию, доказательство владельца и SHA-256 проверяем вместе.
    vi.spyOn(plans, 'checkPlan').mockReturnValue({ names: ['dsh-core', 'dsh-logger'], notes });
    vi.spyOn(tags, 'tagObject').mockReturnValue(oid);
    const tag = { tag: plan.version, sha: oid, object: { type: 'commit', sha: plan.snapshot }, message: `${proof}\n` };
    const release: Release = {
        id: 31,
        name: plan.version,
        tag_name: plan.version,
        target_commitish: 'main',
        draft: false,
        prerelease: false,
        body: notes,
        assets: []
    };
    const core = { id: 1, name: 'dsh-core.tgz', state: 'uploaded', digest: `sha256:${hashes['dsh-core.tgz']}` };
    const logger: Release['assets'][number] = { id: 2, name: 'dsh-logger.tgz', state: 'uploaded', digest: null };
    const state = {
        tagged: true,
        releases: [release],
        assets: [core, logger],
        bytes: 'лог',
        downloads: [] as number[],
        unexpected: [] as string[],
        dropTag: false
    };
    const api = new GitHub(plan.repository, 'fixture', async (url, init) => {
        const { pathname, searchParams } = new URL(String(url));
        const path = pathname.slice(`/repos/${plan.repository}/`.length);
        if ((init?.method ?? 'GET') === 'GET') {
            if (path === `git/matching-refs/tags/${plan.version}`)
                return Response.json(state.tagged ? [{ ref: `refs/tags/${plan.version}`, object: { sha: tag.sha, type: 'tag' } }] : []);
            if (path === `git/tags/${tag.sha}`) return Response.json(tag);
            if (path === 'releases') return Response.json(state.releases);
            if (path === 'releases/31/assets') {
                const page = Number(searchParams.get('page'));
                const link = `<https://api.github.com/repos/${plan.repository}/${path}?page=2>; rel="next"`;
                if (page === 1 && state.assets.length > 1) return Response.json(state.assets.slice(0, 1), { headers: { link } });
                return Response.json(state.assets.slice(page - 1));
            }
            if (path === 'releases/assets/2') {
                state.downloads.push(2);
                if (state.dropTag) state.tagged = false;
                return new Response(state.bytes);
            }
        }
        state.unexpected.push(`${init?.method} ${path}`);
        throw new Error(`Неожиданный запрос: ${path}`);
    });
    const confirm = (record = hashes, owner = plan) => confirmStable(api, owner, record, tmpdir());
    return { tag, release, core, logger, state, confirm };
}

afterEach(() => vi.restoreAllMocks());

describe('Сверка выпуска с журналом без пересборки', () => {
    test('допускает восстановление пустого starter только в своём черновике', async () => {
        const { release, logger, confirm } = fixture();
        Object.assign(logger, { state: 'starter', size: 0 });
        await expect(confirm()).rejects.toThrow();
        release.draft = true;
        expect(await confirm()).toBeUndefined();
        logger.size = 1;
        await expect(confirm()).rejects.toThrow();
    });
    test.each([
        {},
        { ...hashes, extra: '0'.repeat(64) },
        { 'dsh-core.tgz': '0'.repeat(64), 'dsh-other.tgz': '1'.repeat(64) },
        { ...hashes, 'dsh-core.tgz': `sha256:${'0'.repeat(64)}` },
        { ...hashes, 'dsh-core.tgz': 'z'.repeat(64) }
    ])('до создания тега не принимает неверную запись: %j', async record => {
        const { state, confirm } = fixture();
        state.tagged = false;
        state.releases = [];
        await expect(confirm(record)).rejects.toThrow(/архив|SHA-256/);
    });

    test('не выбирает между черновиком и открытым выпуском с тем же тегом', async () => {
        const { state, release, confirm } = fixture();
        state.releases.push({ ...release, draft: true, id: 32 });
        await expect(confirm()).rejects.toThrow(/Несколько/);
        expect(state.downloads).toEqual([]);
    });

    test('не считает пропавший тег разрешением продолжить выпуск или черновик', async () => {
        const { state, release, confirm } = fixture();
        state.tagged = false;
        await expect(confirm()).rejects.toThrow(/тег/);
        release.draft = true;
        await expect(confirm()).rejects.toThrow(/тег/);
    });

    test('сверяет сам тег, его аннотацию, владельца и снимок, даже пока нет выпуска', async () => {
        const { tag, state, confirm } = fixture();
        state.releases = [];
        state.tagged = false;
        await expect(confirm(hashes, { ...plan, repository: 'fork/repo' })).rejects.toThrow();
        await expect(confirm(hashes, { ...plan, number: 0 })).rejects.toThrow();
        state.tagged = true;
        await expect(confirm(hashes, { ...plan, number: 13 })).rejects.toThrow();
        await expect(confirm(hashes, { ...plan, labels: [...plan.labels, { name: 'new' }] })).rejects.toThrow();
        await expect(confirm({ ...hashes, 'dsh-core.tgz': '0'.repeat(64) })).rejects.toThrow();
        tag.message = `${proof} `;
        await expect(confirm()).rejects.toThrow();
        tag.message = proof;
        tag.sha = 'f'.repeat(40);
        await expect(confirm()).rejects.toThrow();
        tag.sha = oid;
        tag.object.sha = plan.after;
        await expect(confirm()).rejects.toThrow();
    });

    test.each([{ id: 0 }, { name: 'v1.2.0' }, { body: `${notes}\n` }, { prerelease: true }, { draft: true, immutable: true }])(
        'останавливается на чужом или изменённом выпуске: %j',
        async mismatch => {
            const { release, confirm, state } = fixture();
            Object.assign(release, mismatch);
            await expect(confirm()).rejects.toThrow();
            expect(state.unexpected).toEqual([]);
        }
    );

    test.each(['лишний', 'дубликат', 'id', 'starter', 'digest', 'байты', 'расхождение списков'])(
        'не подтверждает и не предлагает продолжить при ошибке архива: %s',
        async fault => {
            const { state, release, core, logger, confirm } = fixture();
            if (fault === 'лишний') state.assets.push({ ...core, id: 3, name: 'manual' });
            if (fault === 'дубликат') state.assets.push({ ...core, id: 3 });
            if (fault === 'id') core.id = logger.id;
            if (fault === 'starter') core.state = 'starter';
            if (fault === 'digest') core.digest = `sha256:${'0'.repeat(64)}`;
            if (fault === 'байты') state.bytes = 'подмена';
            if (fault === 'расхождение списков') release.assets.push({ ...core, name: 'manual' });
            await expect(confirm()).rejects.toThrow();
            release.draft = true;
            await expect(confirm()).rejects.toThrow();
            expect(state.unexpected).toEqual([]);
        }
    );

    test('возобновляет только согласованные этапы, не принимает неполный открытый выпуск', async () => {
        const { state, release, core, logger, confirm } = fixture();
        state.tagged = false;
        state.releases = [];
        await expect(confirm()).resolves.toBeUndefined();
        state.tagged = true;
        await expect(confirm()).resolves.toBeUndefined();
        state.releases.push(release);
        state.assets = [];
        release.draft = true;
        await expect(confirm()).resolves.toBeUndefined();
        state.assets.push(core);
        await expect(confirm()).resolves.toBeUndefined();
        release.draft = false;
        await expect(confirm()).rejects.toThrow();
        state.assets.push(logger);
        release.draft = true;
        await expect(confirm()).resolves.toBeUndefined();
        expect(state.downloads).toEqual([2]);
        expect(state.unexpected).toEqual([]);
    });

    test('возвращает id по всем страницам и проверяет байты только без digest, даже если target_commitish = main', async () => {
        const { state, release, core, confirm } = fixture();
        release.assets.push(core);
        release.immutable = true;
        await expect(confirm()).resolves.toBe(31);
        expect(plans.checkPlan).toHaveBeenCalledWith(plan, tmpdir());
        expect(tags.tagObject).toHaveBeenCalledWith(plan, proof, tmpdir());
        expect(state.downloads).toEqual([2]);
        expect(state.unexpected).toEqual([]);
    });

    test('замечает исчезновение тега за время загрузки', async () => {
        const { state, confirm } = fixture();
        state.dropTag = true;
        await expect(confirm()).rejects.toThrow(/тег/);
        expect(state.downloads).toEqual([2]);
    });

    test('не заменяет ошибочный digest скачиванием даже при совпадении байтов', async () => {
        const { state, logger, confirm } = fixture();
        logger.digest = `sha512:${hashes[logger.name]}`;
        await expect(confirm()).rejects.toThrow(/SHA-256/);
        expect(state.downloads).toEqual([]);
    });
});
