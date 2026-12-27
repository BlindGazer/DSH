import { assert, describe, expect, test } from 'vitest';
import { GitHub } from './github-release.ts';
import { type Activity, directOwner, historyPath } from './release-history.ts';

const repo = 'owner/project';
const start = 'a'.repeat(40);
const middle = 'b'.repeat(40);
const tip = 'c'.repeat(40);
const old = 'd'.repeat(40);
const head = 'e'.repeat(40);
const zero = '0'.repeat(40);

function update(id: number, before: string, after: string, activity_type = 'pr_merge'): Activity {
    return { id, before, after, activity_type, ref: 'refs/heads/main' };
}

const push = update(91, start, middle, 'push');
const merge = update(13, middle, tip);

describe('История обновлений main', () => {
    test('находит диапазон по смежным SHA, а не порядку выдачи или id; не захватывает прошлые обновления', () => {
        const prefix = update(3, old, start);
        expect(historyPath(start, tip, [merge, prefix, push])).toEqual([push, merge]);
        expect(historyPath(start, start, [prefix])).toEqual([]);
    });

    test.each([
        ['нет начала', [merge]],
        ['нет конца', [push]],
        ['пробел', [push, update(2, old, tip)]],
        ['повтор страницы', [push, merge, merge]],
        ['повтор id', [push, { ...merge, id: push.id }]],
        ['повтор перехода', [push, merge, { ...merge, id: 42 }]],
        ['два выхода', [push, merge, update(2, middle, old)]],
        ['два входа', [push, merge, update(2, old, middle)]],
        ['две версии вершины', [push, merge, update(2, old, tip)]],
        ['лишний выход из вершины', [push, merge, update(2, tip, old)]],
        ['возврат к началу', [push, merge, update(2, middle, start, 'force_push')]],
        ['откат к началу с пробелом', [push, merge, update(2, old, start, 'force_push')]],
        ['цикл', [push, update(2, middle, start)]],
        ['петля', [update(1, start, start)]],
        ['другая ветка', [push, { ...merge, ref: 'refs/heads/feature/main' }]],
        ['подмена id', [push, { ...merge, id: 1.5 }]],
        ['сокращённый SHA', [update(1, start, 'abcd'), update(2, 'abcd', tip)]],
        ['удаление и создание', [update(1, start, zero), update(2, zero, tip)]]
    ] as const)('останавливается: %s', (_, rows) => {
        expect(() => historyPath(start, tip, rows)).toThrow(/main/);
    });

    test('не считает цикл пустым интервалом и не принимает неверную границу', () => {
        expect(() => historyPath(start, start, [push, update(2, middle, start, 'force_push')])).toThrow(/main/);
        expect(() => historyPath(zero, zero, [])).toThrow(/SHA/);
        expect(() => historyPath('main', 'main', [])).toThrow(/SHA/);
    });
});

const summary = {
    number: 42,
    state: 'closed',
    merged_at: '2026-01-02T03:04:05Z',
    base: { ref: 'main', repo: { full_name: repo }, sha: tip },
    head: { sha: head, ref: 'feature/update', repo: { full_name: repo } }
};
const pull = { ...summary, merged: true, merge_commit_sha: tip };
const associated = `commits/${tip}/pulls?per_page=2`;

function fixture(list: unknown = [summary], detail: unknown = pull) {
    const calls: string[] = [];
    const api = new GitHub(repo, 'fixture', async (url, init) => {
        const path = String(url).replace(`https://api.github.com/repos/${repo}/`, '');
        calls.push(`${init?.method} ${path}`);
        if (path === associated) return Response.json(list);
        if (path === 'pulls/42') return Response.json(detail);
        throw new Error(`Неожиданный запрос ${path}`);
    });
    return { api, calls };
}

describe('Владелец обновления по подменённым ответам REST для основной ветки main', () => {
    test.each([
        ['merge', { [tip]: [start, head] }, [tip], 4],
        ['squash', { [tip]: [start] }, [tip], 3],
        ['rebase', { [tip]: [old], [old]: [middle], [middle]: [start] }, [middle, old, tip], 5]
    ] as const)('%s: берёт весь переход из activity и проверяет только его результат', async (_, parents, transferred, commits) => {
        const [row] = historyPath(start, tip, [update(1, start, tip)]);
        assert(row);
        // Модель первого родителя: у rebase предыдущий коммит не совпадает с началом обновления.
        const range: string[] = [];
        for (let sha = row.after; sha !== row.before; ) {
            range.unshift(sha);
            const first = parents[sha]?.[0];
            assert(first);
            sha = first;
        }
        expect(range).toEqual(transferred);
        const { api, calls } = fixture([{ ...summary, merge_commit_sha: tip }], {
            ...pull,
            commits,
            base: { ...summary.base, sha: old }
        });
        expect(await directOwner(api, row)).toMatchObject({
            number: 42,
            head: summary.head
        });
        expect(calls).toEqual([`GET ${associated}`, 'GET pulls/42']);
    });

    test('три косвенных закрытия и одно общее: владельца определяет единственная связь с результатом', async () => {
        const closed = [1, 2, 42, 3].map(number => ({ ...pull, number }));
        const { api, calls } = fixture([summary]);
        const owner = await directOwner(api, merge);
        expect(closed.filter(pr => pr.number === owner?.number)).toEqual([pull]);
        expect(calls).toEqual([`GET ${associated}`, 'GET pulls/42']);
    });

    test('прямой push не имеет владельца, даже если для SHA есть слитый PR', async () => {
        const { api, calls } = fixture([summary]);
        expect(await directOwner(api, { ...merge, activity_type: 'push' })).toBeUndefined();
        expect(calls).toEqual([]);
    });

    test.each(['force_push', 'merge_queue_merge', 'branch_creation', 'branch_deletion', 'unknown'])(
        'не подменяет %s прямым push или слиянием',
        async activity_type => {
            const row = { ...merge, activity_type };
            const { api, calls } = fixture();
            expect(() => historyPath(middle, tip, [row])).toThrow(/main/);
            await expect(directOwner(api, row)).rejects.toThrow(/main/);
            expect(calls).toEqual([]);
        }
    );

    test.each([
        ['пустой ответ', []],
        ['повтор', [summary, summary]],
        ['два претендента', [summary, { ...summary, number: 7 }]],
        ['ложный массив', { 0: summary, length: 1 }],
        ['иной результат', [{ ...summary, merge_commit_sha: old }]],
        ['неполный номер', [{ ...summary, number: 1.5 }]],
        ['закрытие без слияния', [{ ...summary, merged_at: null }]],
        ['противоречие флагу слияния', [{ ...summary, merged: false }]],
        ['открытый PR', [{ ...summary, state: 'open' }]],
        ['другой проект', [{ ...summary, base: { ...summary.base, repo: { full_name: 'fork/project' } } }]],
        ['сокращённый SHA', [{ ...summary, base: { ...summary.base, sha: 'aaa' } }]]
    ] as const)('не выбирает PR из списка: %s', async (_, list) => {
        const { api, calls } = fixture(list);
        await expect(directOwner(api, merge)).rejects.toThrow(tip);
        expect(calls).toEqual([`GET ${associated}`]);
    });

    test.each([
        { merged: false },
        { merged_at: null },
        { merged_at: '2026-02-02T03:04:05Z' },
        { number: 7 },
        { merge_commit_sha: old },
        { merge_commit_sha: undefined },
        { merge_commit_sha: null },
        { head: { ...summary.head, sha: middle } },
        { head: { ...summary.head, ref: 'pipeline/update' } },
        { head: { ...summary.head, repo: { full_name: 'fork/project' } } },
        { head: { ...summary.head, repo: null } },
        { base: { ...summary.base, sha: zero } },
        { base: { ...summary.base, ref: 'develop' } },
        { base: { ...summary.base, repo: { full_name: 'fork/project' } } }
    ])('останавливается при противоречии с GET PR: %j', async change => {
        const { api, calls } = fixture([summary], { ...pull, ...change });
        await expect(directOwner(api, merge)).rejects.toThrow(tip);
        expect(calls).toEqual([`GET ${associated}`, 'GET pulls/42']);
    });
});
