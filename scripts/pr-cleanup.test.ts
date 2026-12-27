import { describe, expect, test, vi } from 'vitest';
import { cleanup, cleanupEvent } from './pr-cleanup.ts';
import { fixture } from './preview-fixture.ts';

const tag = 'dsh-0.4.0';
const head = '1'.repeat(40);
const merged = '2'.repeat(40);
const other = '3'.repeat(40);
const repo = { full_name: 'example/repo' };
const skip = [{ name: 'release:skip' }];

function model(mode: 'merged' | 'skip' | 'closed' | 'edited' | 'labeled', before?: (path: string) => void) {
    const pull = {
        number: 10,
        head: { sha: head, ref: 'feature/DSH-0.4.0', repo },
        base: { sha: other, ref: mode === 'edited' ? 'develop' : 'main', repo },
        state: mode === 'edited' || mode === 'labeled' ? 'open' : 'closed',
        merged: mode === 'merged' || mode === 'skip',
        labels: mode === 'skip' || mode === 'labeled' ? skip : [],
        merge_commit_sha: merged,
        body: ''
    };
    const event = {
        number: 10,
        pull_request: structuredClone(pull),
        action: mode === 'edited' || mode === 'labeled' ? mode : 'closed',
        changes: { base: { ref: { from: 'main' } } }
    };
    const { api, state } = fixture(path => {
        before?.(path);
        return path === 'pulls/10' ? pull : undefined;
    });
    const { release } = state.seed(tag, 10, head);
    const close = () => cleanupEvent(api, event);
    return { state, api, pull, event, close, release };
}

describe('Очистка только после подтверждения результата PR', () => {
    test('сводка показывает проверенное число вложений, пропуск и повтор без удаления', async () => {
        const { api, close, release } = model('merged');
        release.assets.push({ id: 7, name: '::notice::[foreign](https://example.invalid)', state: 'uploaded', digest: null });
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await close();
        expect(log).toHaveBeenCalledWith(expect.stringContaining('только после проверки стабильного выпуска'));
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Удалён'));
        await cleanup(api, 10, merged);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Удалён предварительный выпуск `dsh-0.4.0`'));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Вложений удалено вместе с ним: 1'));
        expect(log).toHaveBeenCalledWith('Удалён тег `dsh-0.4.0`.');
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('foreign'));
        log.mockClear();
        await cleanup(api, 10, merged);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Выпуск и тег `dsh-0.4.0` отсутствуют'));
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Удалён'));
    });
    test('при обычном слиянии выпуск остаётся до подтверждения именно этого слияния; повтор безопасен', async () => {
        const { api, state, close, release } = model('merged');
        await close();
        await cleanup(api, 10, other);
        expect(state.writes).toEqual([]);
        expect(state.target(tag)).toBe(head);
        expect(state.releases).toEqual([release]);
        await cleanup(api, 10, merged);
        await cleanup(api, 10, merged);
        expect(state.writes).toEqual([`DELETE releases/${release.id}`, `DELETE git/refs/tags/${tag}`]);
        expect(state.releases).toEqual([]);
        expect(state.refs.size).toBe(0);
    });
    test('при сбое после удаления выпуска повтор завершает только удаление тега', async () => {
        const { api, state, release } = model('merged');
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        state.fail = `DELETE git/refs/tags/${tag}`;
        await expect(cleanup(api, 10, merged)).rejects.toThrow(/503/);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Удалён предварительный выпуск `dsh-0.4.0`'));
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Не удалось завершить очистку `dsh-0.4.0`'));
        expect(log).not.toHaveBeenCalledWith('Удалён тег `dsh-0.4.0`.');
        expect(state.releases).not.toContain(release);
        expect(state.target(tag)).toBe(head);
        state.fail = '';
        state.writes = [];
        log.mockClear();
        await cleanup(api, 10, merged);
        expect(state.writes).toEqual([`DELETE git/refs/tags/${tag}`]);
        expect(log).toHaveBeenCalledWith('Удалён тег `dsh-0.4.0`.');
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Удалён предварительный выпуск'));
    });
    test.each(['closed', 'edited', 'skip'] as const)('без ожидания архивов удаляет только свои адреса: %s', async mode => {
        const { state, close, release } = model(mode);
        const legacy = state.seed('pr-10', 10, other);
        const foreign = state.seed('pr-100', 100, other);
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await close();
        const reason = { closed: 'закрыт без слияния', edited: 'изменилась целевая ветка', skip: 'метка `release:skip`' };
        expect(log).toHaveBeenCalledWith(expect.stringContaining(reason[mode]));
        expect(log).toHaveBeenCalledWith('Удалён тег `pr-10`.');
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('pr-100'));
        await close();
        expect(state.writes).toEqual([
            `DELETE releases/${release.id}`,
            `DELETE git/refs/tags/${tag}`,
            `DELETE releases/${legacy.release.id}`,
            'DELETE git/refs/tags/pr-10'
        ]);
        expect(state.releases).toEqual([foreign.release]);
        expect([...state.refs.keys()]).toEqual(['pr-100']);
    });
    test('установка метки сама по себе не разрешает удаление ни до, ни после слияния', async () => {
        const labeled = model('labeled');
        const late = model('merged');
        late.pull.labels = skip;
        for (const { state, close } of [labeled, late]) {
            await close();
            expect(state.writes).toEqual([]);
        }
    });
    test.each(['выпуск', 'тег'])('снятие метки после слияния не отменяет повтор очистки: %s', async failed => {
        const { state, close, pull, release } = model('skip');
        const steps = [`DELETE releases/${release.id}`, `DELETE git/refs/tags/${tag}`] as const;
        state.fail = failed === 'выпуск' ? steps[0] : steps[1];
        await expect(close()).rejects.toThrow(/503/);
        pull.labels = [];
        state.fail = '';
        state.writes = [];
        await close();
        expect(state.writes).toEqual(failed === 'выпуск' ? steps : steps.slice(1));
        expect(state.refs.size).toBe(0);
        expect(state.releases).toEqual([]);
    });
    test.each(['переоткрытие', 'другой SHA', 'другое имя', 'форк', 'другой PR', 'другое слияние', 'другая база'])(
        'повторная проверка перед удалением отклоняет изменение: %s',
        async reason => {
            let reads = 0;
            const { state, close, pull } = model('skip', path => {
                if (path !== 'pulls/10' || ++reads !== 2) return;
                if (reason === 'переоткрытие') pull.state = 'open';
                if (reason === 'другой SHA') pull.head.sha = other;
                if (reason === 'другое имя') pull.head.ref = 'feature/test';
                if (reason === 'форк') pull.head.repo = { full_name: 'fork/repo' };
                if (reason === 'другой PR') pull.number = 100;
                if (reason === 'другое слияние') pull.merge_commit_sha = other;
                if (reason === 'другая база') pull.base.ref = 'develop';
            });
            await close();
            expect(state.writes).toEqual([]);
            expect(state.target(tag)).toBe(head);
        }
    );
    test('после переоткрытия между удалениями сохраняет тег', async () => {
        const { state, close, pull, release } = model('closed', path => {
            if (path === 'pulls/10' && state.writes.length) pull.state = 'open';
        });
        await close();
        expect(state.writes).toEqual([`DELETE releases/${release.id}`]);
        expect(state.target(tag)).toBe(head);
    });
    test('после удаления выпуска не удаляет заново созданный тег', async () => {
        const { state, close, release } = model('closed', path => {
            if (path === `git/matching-refs/tags/${tag}` && state.writes.length) state.seed(tag, 10, other);
        });
        await expect(close()).rejects.toThrow(/владелец/);
        expect(state.writes).toEqual([`DELETE releases/${release.id}`]);
        expect(state.target(tag)).toBe(other);
    });
    test('ошибка чтения не принимается за отсутствие выпуска', async () => {
        const { state, close } = model('closed');
        state.fail = 'GET releases';
        await expect(close()).rejects.toThrow(/503/);
        expect(state.writes).toEqual([]);
        expect(state.target(tag)).toBe(head);
    });
    test('не принимает редактирование описания за смену целевой ветки', async () => {
        const { state, event, close } = model('edited');
        event.changes.base.ref.from = 'develop';
        await close();
        expect(state.writes).toEqual([]);
    });
    test('не трогает тег другого владельца даже после подтверждения слияния', async () => {
        const { state, api } = model('merged');
        state.refs.clear();
        state.releases = [];
        state.seed(tag, 100, head);
        await expect(cleanup(api, 10, merged)).rejects.toThrow(/принадлежность/);
        expect(state.writes).toEqual([]);
    });
});
