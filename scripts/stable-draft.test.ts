import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { GitHub, type Release } from './github-release.ts';
import { publishDraft } from './stable-draft.ts';

const version = '1.2.0';
const after = 'a'.repeat(40);
const notes = '## Русский\n\n### Hub\n- Исправление\n\n## English\n\n### Hub\n- Fix';
const fields = { tag_name: version, target_commitish: after, name: version, body: notes, prerelease: false };
const files = new Map<string, Buffer>([
    ['dsh-core.tgz', Buffer.from('ядро')],
    ['dsh-logger.tgz', Buffer.from('лог')]
]);
const digest = (bytes: Buffer) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

function fixture() {
    const release: Release = { ...fields, id: 31, draft: true, assets: [] };
    const state = {
        releases: [release],
        writes: [] as string[],
        downloads: [] as number[],
        fail: '',
        denied: -1,
        assetReads: 0,
        reads: [] as string[],
        directStatus: 200,
        replaceTag: false,
        disagree: '',
        afterWrite: undefined as ((operation: string) => void) | undefined
    };
    const guard = async () => {
        if (state.writes.length === state.denied || (state.replaceTag && state.assetReads >= 2)) throw new Error('Сменился владелец тега');
    };
    const api = new GitHub('example/repo', 'fixture', async (url, init) => {
        const { hostname, pathname, searchParams } = new URL(String(url));
        const path = pathname.replace('/repos/example/repo/', '');
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
            state.reads.push(path);
            if (path === 'releases/31') return Response.json(release, { status: state.directStatus });
            if (path === 'releases' || path === 'releases/31/assets') {
                if (path === 'releases/31/assets') state.assetReads++;
                expect(searchParams.get('per_page')).toBe('100');
                const page = Number(searchParams.get('page'));
                const rows = path === 'releases' ? state.releases.map(r => ({ ...r, assets: r.assets.slice(0, 30) })) : release.assets;
                return Response.json(rows.slice((page - 1) * 100, page * 100));
            }
            if (path === 'releases/assets/1') {
                state.downloads.push(1);
                return new Response(state.fail === 'download' ? 'подмена' : 'ядро');
            }
            throw new Error(`Неожиданный запрос: ${path}`);
        }
        const operation = searchParams.get('name') ?? `${method} ${path}`;
        state.writes.push(operation);
        if (operation === 'DELETE releases/assets/102') {
            expect(release.assets.at(-1)).toMatchObject({ id: 102, size: 0, state: 'starter' });
            release.assets.pop();
            return new Response(null, { status: 204 });
        }
        if (state.fail === operation) return new Response(null, { status: 503 });
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
        if (operation === 'POST releases') {
            expect(body).toEqual({ ...fields, draft: true });
            state.releases.push(release);
        } else if (operation === 'PATCH releases/31') {
            expect(body).toEqual({ draft: false, prerelease: false, make_latest: 'true' });
            release.draft = false;
        } else {
            expect(`${method} ${hostname}/${path}`).toBe('POST uploads.github.com/releases/31/assets');
            const bytes = Buffer.from(await new Response(init?.body).arrayBuffer());
            expect(bytes).toEqual(files.get(operation));
            release.assets.push({ id: release.assets.length + 1, name: operation, state: 'uploaded', digest: digest(bytes) });
        }
        const result = structuredClone(body ? release : release.assets.at(-1));
        if (!result) throw new Error('Нет данных ответа');
        if (operation === state.disagree) {
            if ('assets' in result) result.assets = [{ name: 'manual', id: 99, digest: null, state: 'uploaded' }];
            else result.digest = 'bad';
        }
        state.afterWrite?.(operation);
        return Response.json(result);
    });
    const publish = (archives = files, expectedId?: number) => publishDraft(api, version, after, notes, archives, guard, expectedId);
    return { api, release, state, publish };
}

describe('Публикация стабильного выпуска для проверенного слияния', () => {
    test('до первой загрузки достаточно ответа на создание, затем проверяет новый черновик по ID, пока список пуст', async () => {
        const { state, release, publish } = fixture();
        state.releases = [];
        state.afterWrite = operation => {
            if (operation === 'POST releases') state.releases = [];
            if (operation === 'dsh-core.tgz') expect(state.reads).toEqual(['releases']);
            if (operation === 'PATCH releases/31') state.releases = [release];
        };
        await expect(publish()).resolves.toMatchObject({ id: 31, draft: false });
        expect(state.reads.filter(path => path === 'releases/31')).toHaveLength(3);
        expect(state.writes).toEqual(['POST releases', 'dsh-core.tgz', 'dsh-logger.tgz', 'PATCH releases/31']);
    });

    test.each(['другой ID', 'дубликат', 'подмена', '403', '404'])('после первой загрузки останавливается без повторов: %s', async fault => {
        const { state, release, publish } = fixture();
        state.releases = [];
        const conflict = fault === 'другой ID' || fault === 'дубликат';
        state.afterWrite = operation => {
            if (operation !== 'dsh-core.tgz') return;
            state.releases = fault === 'дубликат' ? [release] : [];
            if (conflict) state.releases.push({ ...release, id: 32 });
            else if (fault === 'подмена') release.target_commitish = 'main';
            else state.directStatus = Number(fault);
        };
        await expect(publish()).rejects.toThrow(/владелец|Несколько|Чужой|HTTP 40[34]/);
        expect(state.reads.filter(path => path === 'releases/31')).toHaveLength(conflict ? 0 : 1);
        expect(state.writes).toEqual(['POST releases', 'dsh-core.tgz']);
    });

    test.each(['описание', 'цель', 'архив'])('не открывает изменённый при создании тега черновик: %s', async change => {
        const { api, state, release } = fixture();
        await expect(
            publishDraft(api, version, after, notes, files, async stage => {
                if (stage !== 'publish') return;
                if (change === 'описание') release.body = 'ручная правка';
                else if (change === 'цель') release.target_commitish = 'b'.repeat(40);
                else release.assets.pop();
            })
        ).rejects.toThrow();
        expect(state.writes).toEqual(['dsh-core.tgz', 'dsh-logger.tgz']);
        expect(release.draft).toBe(true);
    });
    test('не заменяет согласованный черновик другим с тем же тегом и текстом, допускает эквивалентные переводы строк', async () => {
        const { state, release, publish } = fixture();
        release.body = notes.replaceAll('\n', '\r\n');
        await expect(publish(files, 32)).rejects.toThrow(/идентификатор/);
        expect(state.writes).toEqual([]);
        await expect(publish(files, 31)).resolves.toMatchObject({
            id: 31,
            draft: false
        });
    });
    test('не удаляет starter, если за время повторного чтения списка сменился владелец тега', async () => {
        const { state, release, publish } = fixture();
        release.assets.push({ id: 102, name: 'dsh-logger.tgz', digest: null, size: 0, state: 'starter' });
        state.replaceTag = true;
        await expect(publish()).rejects.toThrow(/владелец/);
        expect(state.writes).toEqual([]);
    });
    test('после 502 заменяет только подтверждённый пустой starter, сохраняет первый архив', async () => {
        const { release, state, publish } = fixture();
        release.assets.push(
            { id: 1, name: 'dsh-core.tgz', digest: digest(Buffer.from('ядро')), state: 'uploaded' },
            { id: 102, name: 'dsh-logger.tgz', digest: null, size: 0, state: 'starter' }
        );
        state.denied = 0;
        await expect(publish()).rejects.toThrow(/владелец/);
        expect(state.writes).toEqual([]);
        state.denied = -1;
        await publish();
        expect(state.writes).toEqual(['DELETE releases/assets/102', 'dsh-logger.tgz', 'PATCH releases/31']);
    });
    test.each([{ size: 1 }, { size: undefined }, { state: 'uploaded' }, { name: 'manual.tgz' }, { digest: 'sha256:abc' }])(
        'не удаляет неподтверждённый остаток: %j',
        async override => {
            const { release, state, publish } = fixture();
            release.assets.push({ id: 102, name: 'dsh-logger.tgz', state: 'starter', digest: null, size: 0 });
            Object.assign(release.assets[0] ?? {}, override);
            await expect(publish()).rejects.toThrow();
            expect(state.writes).toEqual([]);
        }
    );
    test('частичный сбой: сохраняет черновик, повтор добавляет только недостающий архив, готовый выпуск не трогает', async () => {
        const { state, release, publish } = fixture();
        state.releases = [];
        state.fail = 'dsh-logger.tgz';
        await expect(publish()).rejects.toThrow(/503/);
        expect(state.writes).toEqual(['POST releases', 'dsh-core.tgz', 'dsh-logger.tgz']);
        expect(release.draft).toBe(true);
        state.fail = '';
        state.writes = [];
        const result = await publish();
        expect(result).toEqual({ ...release, draft: false });
        expect(result.assets.map(asset => asset.name)).toEqual([...files.keys()]);
        expect(state.writes).toEqual(['dsh-logger.tgz', 'PATCH releases/31']);
        state.writes = [];
        release.immutable = true;
        await expect(publish()).resolves.toEqual(release);
        state.denied = 0;
        await expect(publish()).rejects.toThrow(/владелец/);
        expect(state.writes).toEqual([]);
    });

    test.each([0, 1, 2, 3])('перед каждой записью проверяет владельца: запрет после %i записей', async denied => {
        const { state, publish } = fixture();
        state.releases = [];
        state.denied = denied;
        await expect(publish()).rejects.toThrow(/владелец/);
        expect(state.writes).toHaveLength(denied);
        state.denied = -1;
        await publish();
        expect(state.writes).toEqual(['POST releases', 'dsh-core.tgz', 'dsh-logger.tgz', 'PATCH releases/31']);
    });

    test('не дополняет черновик с чужой целью, при опубликованном теге GitHub может игнорировать target_commitish', async () => {
        const { state, release, publish } = fixture();
        release.target_commitish = 'main';
        await expect(publish()).rejects.toThrow(/Чужой/);
        expect(state.writes).toEqual([]);
        release.target_commitish = after;
        expect((await publish()).draft).toBe(false);
        release.target_commitish = 'main';
        state.writes = [];
        await publish();
        expect(state.writes).toEqual([]);
    });

    test.each([
        { id: 0 },
        { body: `${notes}\n` },
        { name: `v${version}` },
        { prerelease: true },
        { draft: null },
        { immutable: true },
        { draft: false }
    ])('не исправляет чужое или неполное состояние: %j', async mismatch => {
        const { release, state, publish } = fixture();
        Object.assign(release, mismatch);
        await expect(publish()).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });

    test.each(['лишний', 'дубликат', 'starter', 'SHA-256', 'байты'])('до дозагрузки отвергает проблемный архив: %s', async fault => {
        const { release, state, publish } = fixture();
        const asset: Release['assets'][number] = { id: 1, name: 'dsh-core.tgz', state: 'uploaded', digest: digest(Buffer.from('ядро')) };
        release.assets.push(asset);
        if (fault === 'лишний') asset.name = 'manual.tgz';
        if (fault === 'дубликат') release.assets.push({ ...asset, id: 2 });
        if (fault === 'starter') asset.state = 'starter';
        if (fault === 'SHA-256') asset.digest = 'sha256:bad';
        if (fault === 'байты') {
            asset.digest = null;
            state.fail = 'download';
        }
        await expect(publish()).rejects.toThrow();
        expect(state.writes).toEqual([]);
        if (fault === 'байты') expect(state.downloads).toEqual([1]);
    });

    test('при отсутствии digest проверяет байты и до дозагрузки, и при повторе готового выпуска', async () => {
        const { state, release, publish } = fixture();
        release.assets.push({ id: 1, name: 'dsh-core.tgz', digest: null, state: 'uploaded' });
        await publish();
        expect(state.writes).toEqual(['dsh-logger.tgz', 'PATCH releases/31']);
        expect(state.downloads.length).toBeGreaterThan(0);
        state.writes = [];
        state.fail = 'download';
        await expect(publish()).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });

    test('проверяет следующие страницы выпусков и архивов', async () => {
        const { state, release, publish } = fixture();
        state.releases.push(...Array.from({ length: 99 }, (_, i) => ({ ...release, assets: [], id: 100 + i, tag_name: `pr-${i}` })));
        state.releases.push({ ...release, id: 99 });
        await expect(publish()).rejects.toThrow(/Несколько/);
        state.releases.pop();
        const archives = new Map<string, Buffer>();
        for (let id = 1; id <= 101; id++) {
            const name = `dsh-package-${id}.tgz`;
            const bytes = Buffer.from(name);
            archives.set(name, bytes);
            release.assets.push({ id, name, state: 'uploaded', digest: digest(bytes) });
        }
        release.draft = false;
        await expect(publish(archives)).resolves.toEqual(release);
        archives.delete('dsh-package-101.tgz');
        await expect(publish(archives)).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });

    test.each(['id', 'тег', 'текст', 'готовый', 'хеш'])('после загрузки перечитывает черновик, замечает подмену: %s', async fault => {
        const { state, release, publish } = fixture();
        state.afterWrite = operation => {
            if (operation !== 'dsh-core.tgz') return;
            if (fault === 'id') release.id++;
            if (fault === 'тег') release.tag_name = '1.2.1';
            if (fault === 'текст') release.body = 'ручная правка';
            if (fault === 'готовый') release.draft = false;
            if (fault === 'хеш') {
                for (const asset of release.assets) asset.digest = 'bad';
            }
        };
        await expect(publish()).rejects.toThrow();
        expect(state.writes).toEqual(['dsh-core.tgz']);
    });

    test('успешного ответа PATCH недостаточно: повторно проверяет опубликованное состояние', async () => {
        const { state, release, publish } = fixture();
        state.afterWrite = operation => {
            if (operation === 'PATCH releases/31') release.assets.pop();
        };
        await expect(publish()).rejects.toThrow();
        expect(state.writes.at(-1)).toBe('PATCH releases/31');
        state.writes = [];
        await expect(publish()).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });

    test.each(['POST releases', 'dsh-core.tgz', 'PATCH releases/31'])('не игнорирует противоречие в ответе %s', async operation => {
        const { state, publish } = fixture();
        state.releases = [];
        state.disagree = operation;
        await expect(publish()).rejects.toThrow();
        expect(state.writes.at(-1)).toBe(operation);
    });

    test('потеря ответа после открытия: при повторе не публикует заново', async () => {
        const { state, publish } = fixture();
        state.afterWrite = operation => {
            if (operation === 'PATCH releases/31') throw new Error('Обрыв соединения');
        };
        await expect(publish()).rejects.toThrow(/Обрыв/);
        state.writes = [];
        await expect(publish()).resolves.toMatchObject({ ...fields, draft: false });
        expect(state.writes).toEqual([]);
    });
});
