import { describe, expect, test, vi } from 'vitest';
import { fixture } from './preview-fixture.ts';
import { putPreview, removePreview } from './preview-state.ts';

const head = '1'.repeat(40);
const next = '2'.repeat(40);
const tag = 'test-feature';
const version = `1.0.0-${tag}`;
const files = new Map([
    ['dsh-core.tgz', Buffer.from('тест')],
    ['dsh-logger.tgz', Buffer.from('лог')]
]);

function model(get?: (path: string) => object | undefined) {
    const { api, state } = fixture(get);
    const guard = vi.fn(async () => {});
    const publish = (sha = head, bytes = files, notes = 'Заметки') => putPreview(api, 42, sha, version, notes, bytes, guard, tag);
    const cleanup = () => removePreview(api, 42, async () => true, tag);
    return { api, state, guard, publish, cleanup };
}

describe('Неизменный адрес предварительного выпуска', () => {
    test('меняет файлы, описание и тег без замены выпуска и без записи при повторе', async () => {
        const { state, publish } = model();
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await publish();
        expect(log).toHaveBeenCalledWith(expect.stringContaining(`\`${version}\` опубликован в GitHub Releases`));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('загружено в этом запуске: 2, проверено по публичным ссылкам: 2'));
        const first = structuredClone(state.releases[0]);
        expect(first).toMatchObject({
            draft: false,
            prerelease: true,
            tag_name: tag,
            name: version,
            body: '<!-- DSH preview PR #42 -->\n\nЗаметки'
        });
        state.writes = [];
        await publish();
        expect(state.writes).toEqual([]);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('уже актуален'));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('загружено в этом запуске: 0, проверено по публичным ссылкам: 2'));
        const updated = new Map(files).set('dsh-logger.tgz', Buffer.from('новый'));
        await publish(next, updated, 'Другие заметки');
        expect(log).toHaveBeenCalledWith(expect.stringContaining('обновлён в GitHub Releases'));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('загружено в этом запуске: 1, проверено по публичным ссылкам: 2'));
        expect(state.releases).toHaveLength(1);
        expect(state.releases[0]).toMatchObject({
            id: first?.id,
            tag_name: tag,
            name: version,
            body: '<!-- DSH preview PR #42 -->\n\nДругие заметки'
        });
        expect(state.target(tag)).toBe(next);
        expect(state.writes).toEqual([
            `DELETE releases/assets/${first?.assets[1]?.id}`,
            `POST releases/${first?.id}/assets`,
            'POST git/tags',
            `PATCH git/refs/tags/${tag}`,
            `PATCH releases/${first?.id}`
        ]);
        expect([...state.files.values()]).toEqual([...updated.values()]);
    });
    test('сохраняет тег и восстанавливает частичную замену на прежнем выпуске', async () => {
        const { state, publish } = model();
        await publish();
        const first = state.releases[0];
        if (!first) throw new Error();
        state.fail = `POST releases/${first.id}/assets`;
        const updated = new Map(files).set('dsh-core.tgz', Buffer.from('исправлено'));
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await expect(publish(next, updated)).rejects.toThrow(/503/);
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('обновлён'));
        expect(state.releases[0]).toBe(first);
        expect(first.assets.map(asset => asset.name)).toEqual(['dsh-logger.tgz']);
        expect(state.target(tag)).toBe(head);
        state.fail = '';
        await publish(next, updated);
        expect(state.target(tag)).toBe(next);
        expect(state.releases[0]).toBe(first);
        expect(first.assets).toHaveLength(2);
    });
    test('без дайджеста сверяет фактические байты по ID, не пересылает токен хранилищу', async () => {
        const { state, publish } = model();
        await publish();
        const asset = state.releases[0]?.assets[0];
        if (!asset) throw new Error();
        asset.digest = null;
        state.writes = [];
        await publish();
        expect(state.writes).toEqual([]);
    });
    test('обновляет свой пустой черновик с прежним заголовком, аннотированным тегом и прежним target_commitish', async () => {
        const { api, state, guard } = model();
        const { release } = state.seed(tag, 15, head);
        release.draft = true;
        release.name = `2.0.0-${tag}`;
        release.body = '<!-- DSH preview PR #15 -->\r\n\r\nЗаметки';
        release.target_commitish = next;
        await putPreview(api, 15, head, version, 'Заметки', files, guard, tag);
        expect(state.writes).not.toContain('POST releases');
        expect(state.requests).toContain(`GET releases/${release.id}`);
        expect(state.releases).toEqual([release]);
        expect(release).toMatchObject({ draft: false, name: version, tag_name: tag });
        expect(release.assets).toHaveLength(2);
        expect(state.target(tag)).toBe(head);
        release.body = '<!-- DSH preview PR #15 -->\r\n\r\nЗаметки';
        state.writes = [];
        await putPreview(api, 15, head, version, 'Заметки', files, guard, tag);
        expect(state.writes).toEqual([]);
    });
    test('при запаздывающем списке и временном ответе 404 читает созданный черновик по номеру, не повторяя создание', async () => {
        let reads = 0;
        const { state, publish } = model(path => {
            if (path === 'releases') return [];
            if (path === `releases/${state.releases[0]?.id}` && ++reads === 1) return new Response(null, { status: 404 });
            return undefined;
        });
        await publish();
        expect(reads).toBeGreaterThan(1);
        expect(state.writes.filter(request => request === 'POST releases')).toHaveLength(1);
        expect(state.releases[0]?.draft).toBe(false);
    });
    test('при недоступности созданного черновика останавливается с его номером после трёх чтений', async () => {
        const { state, publish } = model(path => {
            if (path === `releases/${state.releases[0]?.id}`) return new Response(null, { status: 404 });
            return undefined;
        });
        await expect(publish()).rejects.toThrow(new RegExp(`Не виден черновик \\d+ для ${tag.replaceAll('.', '\\.')}`));
        expect(state.requests.filter(request => request === `GET releases/${state.releases[0]?.id}`)).toHaveLength(3);
        expect(state.writes).toEqual(['POST git/tags', 'POST git/refs', 'POST releases']);
    });
    test('повторяет только чтение при задержке видимости вложения, переноса тега и обновления описания', async () => {
        let attachment = true;
        let annotation = true;
        let metadata = true;
        const { state, publish } = model(path => {
            if (attachment && path === `releases/${release.id}/assets` && release.assets.length) {
                attachment = false;
                return [];
            }
            if (annotation && path === `git/matching-refs/tags/${tag}` && state.target(tag) === next) {
                annotation = false;
                return [{ ref: `refs/tags/${tag}`, object: { type: 'tag', sha: original.sha } }];
            }
            if (metadata && path === `releases/${release.id}` && release.name === version) {
                metadata = false;
                return { ...release, name: tag, body: '<!-- DSH preview PR #42 -->\n\nNotes' };
            }
            return undefined;
        });
        const { release, annotation: original } = state.seed(tag, 42, head);
        await publish(next);
        expect([attachment, annotation, metadata]).toEqual([false, false, false]);
        expect(state.writes).toEqual([
            `POST releases/${release.id}/assets`,
            `POST releases/${release.id}/assets`,
            'POST git/tags',
            `PATCH git/refs/tags/${tag}`,
            `PATCH releases/${release.id}`
        ]);
    });
    test('не затирает изменившееся описание, даже если отметка владельца на месте', async () => {
        const { state, publish } = model(path => {
            if (path === `releases/${release.id}`) return { ...release, body: '<!-- DSH preview PR #42 -->\n\nПравка' };
            return undefined;
        });
        const { release } = state.seed(tag, 42, head);
        await expect(publish()).rejects.toThrow(/Изменилось описание выпуска/);
        expect(state.writes).toEqual([]);
    });
    test('без тега не присваивает черновик по одному описанию, но разрешает публикацию под другим именем', async () => {
        const { state, publish, api, guard } = model();
        const { release } = state.seed(tag, 42, head);
        release.draft = true;
        state.refs.clear();
        await expect(publish()).rejects.toThrow(`Нет тега ${tag} для выпуска ${release.id}. Требуется ручная проверка владельцем`);
        expect(state.writes).toEqual([]);
        await putPreview(api, 43, head, '1.0.0-other', 'Заметки', files, guard, 'other');
        expect(state.releases).toHaveLength(2);
        expect(release.draft).toBe(true);
    });
    test('восстанавливает пустую запись после незавершённой передачи файла', async () => {
        const { state, publish } = model();
        const { release } = state.seed(tag, 42, head);
        release.draft = true;
        release.assets.push({ id: 80, name: 'dsh-core.tgz', state: 'starter', size: 0, digest: null });
        await publish();
        expect(state.writes[0]).toBe('DELETE releases/assets/80');
        expect(release.assets).toHaveLength(2);
        expect(release.draft).toBe(false);
    });
    test.each(['id', 'state', 'size', 'bytes'])('отклоняет подмену перед удалением вложения: %s', async field => {
        let reads = 0;
        const { state, publish } = model(path => {
            const asset = state.releases[0]?.assets[0];
            if (state.writes.length || !asset || path !== `releases/assets/${asset.id}` || ++reads !== 1) return undefined;
            if (field === 'id') asset.id++;
            if (field === 'state') asset.state = 'starter';
            if (field === 'size') asset.size = 42;
            if (field === 'bytes') state.files.set(asset.id, Buffer.from('тест'.toUpperCase()));
            return undefined;
        });
        await publish();
        state.writes = [];
        await expect(publish(next, new Map(files).set('dsh-core.tgz', Buffer.from('новый')))).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });
    test.each([{ prerelease: false }, { body: '<!-- DSH preview PR #77 -->' }, { immutable: true }])(
        'перед удалением отклоняет противоречие между списком и чтением по номеру: %j',
        async change => {
            let reads = 0;
            const { state, publish } = model(path => {
                if (path === 'releases' && !state.writes.length && ++reads === 4) return [{ ...state.releases[0], ...change }];
                return undefined;
            });
            await publish();
            state.writes = [];
            reads = 0;
            await expect(publish(next, new Map(files).set('dsh-core.tgz', Buffer.from('новый')))).rejects.toThrow();
            expect(reads).toBe(4);
            expect(state.writes).toEqual([]);
        }
    );
    test('между удалением и загрузкой повторно проверяет актуальность', async () => {
        const { state, publish, guard } = model();
        await publish();
        state.writes = [];
        guard.mockImplementation(async () => {
            if (state.writes.length) throw new Error('запоздалый запуск');
        });
        await expect(publish(next, new Map(files).set('dsh-core.tgz', Buffer.from('новый')))).rejects.toThrow('запоздалый запуск');
        expect(state.writes).toEqual([expect.stringMatching(/^DELETE releases\/assets\//)]);
        expect(state.target(tag)).toBe(head);
    });
    test.each(['сбой сборки', 'поздняя попытка', 'release:skip'])('предыдущий выпуск сохраняется: %s', async reason => {
        const { state, publish, guard } = model();
        await publish();
        state.writes = [];
        if (reason !== 'сбой сборки') guard.mockRejectedValue(new Error(reason));
        await expect(publish(next, reason === 'сбой сборки' ? new Map() : files)).rejects.toThrow();
        expect(state.writes).toEqual([]);
        expect(state.target(tag)).toBe(head);
    });
    test('изменение PR во время последней проверки владельца исключает замену', async () => {
        let reads = 0;
        const { state, publish, guard } = model(path => {
            if (path.startsWith('git/tags/') && ++reads === 2) guard.mockRejectedValue(new Error('закрыт'));
            return undefined;
        });
        state.seed(tag, 42, head);
        await expect(publish(next)).rejects.toThrow(/закрыт/);
        expect(state.writes).toEqual([]);
    });
    test.each([
        'чужой владелец',
        'ручной тег',
        'стабильный выпуск',
        'чужой черновик',
        'два выпуска',
        'другой объект',
        'другое имя',
        'неизменяемый выпуск'
    ])('не изменяет занятый адрес: %s', async condition => {
        const { state, publish, cleanup } = model();
        const { annotation, release } = state.seed(tag, 42, head);
        if (condition === 'чужой владелец') annotation.message = 'DSH preview PR #420';
        if (condition === 'ручной тег') state.refs.set(tag, { type: 'commit', sha: head });
        if (condition === 'стабильный выпуск') release.prerelease = false;
        if (condition === 'чужой черновик') {
            release.draft = true;
            release.body = 'manual';
        }
        if (condition === 'два выпуска') state.releases.push({ ...release, id: 99 });
        if (condition === 'другой объект') annotation.sha = next;
        if (condition === 'другое имя') annotation.tag = 'other';
        if (condition === 'неизменяемый выпуск') release.immutable = true;
        await expect(publish()).rejects.toThrow();
        await expect(cleanup()).rejects.toThrow();
        expect(state.writes).toEqual([]);
    });
    test('не открывает выпуск при подмене байтов и восстанавливает тот же черновик', async () => {
        const { state, publish } = model();
        state.corrupt = true;
        await expect(publish()).rejects.toThrow(/архивы/);
        const draft = state.releases[0];
        expect(draft?.draft).toBe(true);
        state.corrupt = false;
        await publish();
        expect(state.releases[0]).toBe(draft);
        expect(draft?.draft).toBe(false);
    });
    test('останавливается при закрытии во время загрузки и допускает новое открытие', async () => {
        const { state, publish, guard, cleanup } = model();
        guard.mockImplementation(async () => {
            if (state.releases[0]?.assets.length) throw new Error('закрыт');
        });
        await expect(publish()).rejects.toThrow(/закрыт/);
        const draft = state.releases[0];
        expect(draft?.draft).toBe(true);
        await cleanup();
        expect(state.releases).toEqual([]);
        guard.mockResolvedValue(undefined);
        await publish();
        expect(state.releases[0]?.draft).toBe(false);
        expect(state.releases[0]?.id).not.toBe(draft?.id);
    });
});

describe('Проверка всех ссылок выпуска', () => {
    const packages = new Map(
        ['agents-router', 'core', 'logger', 'logger-core', 'openai-hub', 'proxy-provider', 'workspace-manager'].map(name => [
            `dsh-${name}.tgz`,
            Buffer.from(name)
        ])
    );
    test.each(['успех', 'устарела ссылка', 'ссылка недоступна', 'подмена данных API'])(
        'проверяет архивы без удаления старых адресов: %s',
        async reason => {
            const { api, state } = fixture(path => {
                if (reason === 'подмена данных API' && path.startsWith('releases/assets/'))
                    state.files.set(Number(path.split('/')[2]), Buffer.from('подмена'));
                return undefined;
            }, 'BlindGazer/DSH');
            const old = state.seed('pr-10', 10, next);
            const path = `/BlindGazer/DSH/releases/download/${tag}/dsh-openai-hub.tgz`;
            if (reason === 'ссылка недоступна') state.fail = `GET ${path}`;
            if (reason === 'устарела ссылка') state.staleLink = path;
            using log = vi.spyOn(console, 'log').mockImplementation(() => {});
            const result = putPreview(api, 10, head, version, 'Notes', packages, async () => {}, tag);
            if (reason === 'успех') {
                await result;
                expect(log).toHaveBeenCalledWith(`https://github.com${path}`);
                expect(state.requests.filter(request => request.startsWith('GET /BlindGazer/DSH/releases/download/'))).toHaveLength(7);
                expect(state.requests.filter(request => request.startsWith('GET releases/assets/'))).toHaveLength(7);
            } else {
                await expect(result).rejects.toThrow();
                expect(log).not.toHaveBeenCalledWith(expect.stringContaining('опубликован'));
            }
            expect(state.releases).toContain(old.release);
            expect(state.target('pr-10')).toBe(next);
            expect(state.writes.some(request => request.startsWith('DELETE'))).toBe(false);
        }
    );
});
