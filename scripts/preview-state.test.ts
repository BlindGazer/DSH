import { describe, expect, test, vi } from 'vitest';
import { fixture } from './preview-fixture.ts';
import { putPreview, removePreview } from './preview-state.ts';

const head = '1'.repeat(40);
const next = '2'.repeat(40);
const tag = 'dsh-0.4.0';
const version = '1.1.3-dsh-0.4.0';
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
        expect(log).toHaveBeenCalledWith(expect.stringContaining('`1.1.3-dsh-0.4.0` опубликован в GitHub Releases'));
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
            'PATCH git/refs/tags/dsh-0.4.0',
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
