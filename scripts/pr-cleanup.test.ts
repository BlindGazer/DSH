import { describe, expect, test, vi } from 'vitest';
import { cleanup, stableSweep, sweep } from './pr-cleanup.ts';
import { fixture } from './preview-fixture.ts';
import { putPreview } from './preview-state.ts';

const tag = 'test-feature';
const head = '1'.repeat(40);
const merged = '2'.repeat(40);
const other = '3'.repeat(40);
const repo = { full_name: 'example/repo' };
const skip = [{ name: 'release:skip' }];

function model(mode: 'merged' | 'skip' | 'closed' | 'edited' | 'labeled', before?: (path: string) => void) {
    const pull = {
        number: 10,
        head: { sha: head, ref: `feature/${tag.toUpperCase()}`, repo },
        base: { sha: other, ref: mode === 'edited' ? 'develop' : 'main', repo },
        state: mode === 'labeled' ? 'open' : 'closed',
        merged: mode === 'merged' || mode === 'skip',
        labels: mode === 'skip' || mode === 'labeled' ? skip : [],
        merge_commit_sha: merged,
        body: ''
    };
    const main = { ref: 'refs/heads/main', object: { type: 'commit', sha: other } };
    const { api, state } = fixture(path => {
        before?.(path);
        if (path === 'git/ref/heads/main') return main;
        return path === 'pulls/10' ? pull : undefined;
    });
    const { release } = state.seed(tag, 10, head);
    const deferred = () => stableSweep(api, other);
    return { state, api, pull, deferred, release, main };
}

const file = { id: 7, name: 'dsh-core.tgz', state: 'uploaded', digest: null, size: 4 };

describe('Очистка только после подтверждения результата запроса', () => {
    test('сводка показывает проверенное число вложений и повтор без удаления', async () => {
        const { api, state, release } = model('merged');
        release.assets.push(file);
        state.files.set(file.id, Buffer.from('data'));
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await cleanup(api, 10, merged, other);
        expect(log).toHaveBeenCalledWith(expect.stringContaining(`Удалён предварительный выпуск \`${tag}\``));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Вложений удалено вместе с ним: 1'));
        expect(log).toHaveBeenCalledWith(`Удалён тег \`${tag}\`.`);
        log.mockClear();
        await cleanup(api, 10, merged, other);
        expect(log).toHaveBeenCalledWith(expect.stringContaining(`Выпуск и тег \`${tag}\` отсутствуют`));
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Удалён'));
    });
    test('при обычном слиянии выпуск остаётся до подтверждения именно этого слияния; повтор безопасен', async () => {
        const { api, state, deferred, release } = model('merged');
        await deferred();
        await cleanup(api, 10, other, other);
        expect(state.writes).toEqual([]);
        expect(state.target(tag)).toBe(head);
        expect(state.releases).toEqual([release]);
        await cleanup(api, 10, merged, other);
        await cleanup(api, 10, merged, other);
        expect(state.writes).toEqual([`DELETE releases/${release.id}`, `DELETE git/refs/tags/${tag}`]);
        expect(state.releases).toEqual([]);
        expect(state.refs.size).toBe(0);
    });
    test.each(['merged', 'closed'] as const)('после удаления выпуска повтор завершает только удаление тега: %s', async mode => {
        const { api, state, deferred, release } = model(mode);
        const run = mode === 'merged' ? () => cleanup(api, 10, merged, other) : deferred;
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        state.fail = `DELETE git/refs/tags/${tag}`;
        await expect(run()).rejects.toThrow(/503/);
        expect(log).toHaveBeenCalledWith(expect.stringContaining(`Удалён предварительный выпуск \`${tag}\``));
        expect(log).toHaveBeenCalledWith(expect.stringContaining(`Не удалось завершить очистку \`${tag}\``));
        expect(log).not.toHaveBeenCalledWith(`Удалён тег \`${tag}\`.`);
        expect(state.releases).not.toContain(release);
        expect(state.target(tag)).toBe(head);
        state.fail = '';
        state.writes = [];
        log.mockClear();
        await run();
        expect(state.writes).toEqual([`DELETE git/refs/tags/${tag}`]);
        expect(log).toHaveBeenCalledWith(`Удалён тег \`${tag}\`.`);
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Удалён предварительный выпуск'));
    });
    test('находит черновик на второй странице, не удаляет старые имена, чужие выпуски или черновик без тега', async () => {
        const { state, deferred, release } = model('closed');
        release.draft = true;
        const old = state.seed('pr-10', 10, other);
        const orphan = state.seed('orphan', 42, other);
        orphan.release.draft = true;
        state.refs.delete('orphan');
        for (let i = 0; i < 100; i++) state.seed(`1.0.${i}`, 100, other);
        const ref = state.refs.get(tag);
        if (!ref) throw new Error();
        state.refs.delete(tag);
        state.refs.set(tag, ref);
        state.releases.reverse();
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await deferred();
        expect(log).toHaveBeenCalledWith(expect.stringContaining(`Черновик ${orphan.release.id} без тега`));
        expect(state.requests.filter(request => request === 'GET tags')).toHaveLength(2);
        expect(state.writes).toEqual([`DELETE releases/${release.id}`, `DELETE git/refs/tags/${tag}`]);
        expect(state.releases).toContain(old.release);
        expect(state.releases).toContain(orphan.release);
    });
    test.each(['skip', 'merged', 'edited', 'labeled'] as const)(
        'отложенная очистка не трогает слитый, открытый или сменивший базу запрос: %s',
        async mode => {
            const { state, deferred, pull } = model(mode);
            await deferred();
            pull.labels = mode === 'skip' ? [] : skip;
            await deferred();
            expect(state.writes).toEqual([]);
        }
    );
    test.each(['переоткрытие', 'другой SHA', 'другое имя', 'форк', 'другой запрос', 'слияние', 'другая база'])(
        'повторная проверка перед удалением отклоняет изменение: %s',
        async reason => {
            let reads = 0;
            const { state, deferred, pull } = model('closed', path => {
                if (path !== 'pulls/10' || ++reads !== 3) return;
                if (reason === 'переоткрытие') pull.state = 'open';
                if (reason === 'другой SHA') pull.head.sha = other;
                if (reason === 'другое имя') pull.head.ref = `bugfix/${tag.toUpperCase()}`;
                if (reason === 'форк') pull.head.repo = { full_name: 'fork/repo' };
                if (reason === 'другой запрос') pull.number = 100;
                if (reason === 'слияние') pull.merged = true;
                if (reason === 'другая база') pull.base.ref = 'develop';
            });
            await deferred();
            expect(state.writes).toEqual([]);
            expect(state.target(tag)).toBe(head);
        }
    );
    test.each(['merged', 'closed'] as const)('не удаляет при неподтверждённой базе с первого чтения: %s', async mode => {
        const { api, state, pull, deferred } = model(mode);
        pull.base.sha = '';
        if (mode === 'merged') await cleanup(api, 10, merged, other);
        else await deferred();
        expect(state.writes).toEqual([]);
    });
    test.each([1, 3, 4])('стабильный обход проверяет main до обхода и каждого удаления: смена при чтении %i', async at => {
        let reads = 0;
        const { main, state, deferred, release } = model('closed', path => {
            if (path === 'git/ref/heads/main' && ++reads === at) main.object.sha = head;
        });
        await expect(deferred()).rejects.toThrow(/Изменилась main/);
        if (at === 1) expect(state.requests).toEqual(['GET git/ref/heads/main']);
        expect(state.writes).toEqual(at === 4 ? [`DELETE releases/${release.id}`] : []);
        expect(state.target(tag)).toBe(head);
    });
    test('смена main между адресными удалениями сохраняет тег', async () => {
        const { api, main, state, release } = model('merged', path => {
            if (path === 'git/ref/heads/main' && state.writes.length) main.object.sha = head;
        });
        await expect(cleanup(api, 10, merged, other)).rejects.toThrow(/Изменилась main/);
        expect(state.writes).toEqual([`DELETE releases/${release.id}`]);
        expect(state.target(tag)).toBe(head);
    });
    test('при смене инициатора не удаляет предварительный выпуск', async () => {
        const { api, state } = model('closed');
        let checks = 0;
        await expect(
            sweep(api, async () => {
                if (++checks === 3) throw new Error('новая вершина');
            })
        ).rejects.toThrow('новая вершина');
        expect(state.writes).toEqual([]);
    });
    test('после переоткрытия между удалениями сохраняет тег', async () => {
        const { state, deferred, pull, release } = model('closed', path => {
            if (path === 'pulls/10' && state.writes.length) pull.state = 'open';
        });
        await deferred();
        expect(state.writes).toEqual([`DELETE releases/${release.id}`]);
        expect(state.target(tag)).toBe(head);
    });
    test('после удаления выпуска не удаляет заново созданный тег', async () => {
        const { state, deferred, release } = model('closed', path => {
            if (path === `git/matching-refs/tags/${tag}` && state.writes.length) state.seed(tag, 10, other);
        });
        await expect(deferred()).rejects.toThrow(/владелец/);
        expect(state.writes).toEqual([`DELETE releases/${release.id}`]);
        expect(state.target(tag)).toBe(other);
    });
    test('ошибка чтения не принимается за отсутствие выпуска', async () => {
        const { state, deferred } = model('closed');
        state.fail = 'GET releases';
        await expect(deferred()).rejects.toThrow(/503/);
        expect(state.writes).toEqual([]);
        expect(state.target(tag)).toBe(head);
    });
    test('не трогает тег другого владельца даже после подтверждения слияния', async () => {
        const { state, api } = model('merged');
        state.refs.clear();
        state.releases = [];
        state.seed(tag, 100, head);
        await expect(cleanup(api, 10, merged, other)).rejects.toThrow(/принадлежность/);
        expect(state.writes).toEqual([]);
    });
    test('не удаляет выпуск с изменёнными байтами вложения при прежних размере и идентификаторе', async () => {
        let reads = 0;
        const { state, release, deferred } = model('closed', path => {
            if (path === `releases/assets/${file.id}` && ++reads === 2) state.files.set(file.id, Buffer.from('evil'));
        });
        release.assets.push(file);
        state.files.set(file.id, Buffer.from('data'));
        await expect(deferred()).rejects.toThrow(/содержимое/);
        expect(state.writes).toEqual([]);
    });
    test('при повторном использовании имени сначала очищает старый закрытый запрос, затем допускает новую публикацию', async () => {
        const { state, api, release, deferred } = model('closed');
        const publish = () =>
            putPreview(api, 11, other, `1.0.0-${tag}`, 'Notes', new Map([[file.name, Buffer.from('data')]]), async () => {}, tag);
        await expect(publish()).rejects.toThrow(/принадлежность/);
        expect(state.writes).toEqual([]);
        await deferred();
        await publish();
        expect(state.writes.slice(0, 2)).toEqual([`DELETE releases/${release.id}`, `DELETE git/refs/tags/${tag}`]);
        expect(state.releases).toHaveLength(1);
        expect(state.releases[0]?.id).not.toBe(release.id);
        expect(state.target(tag)).toBe(other);
    });
});
