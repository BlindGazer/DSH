import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { GitHub } from './github-release.ts';
import { ReleaseLedger } from './release-ledger.ts';

const repository = 'example/repo';
const base = 'b'.repeat(40);
const branch = 'heads/dsh-release-ledger';
const ref = `refs/${branch}`;
const lookup = `GET git/matching-refs/${branch}`;
const update = `PATCH git/refs/${branch}`;
const file = { path: 'journal.json', type: 'blob', mode: '100644' };
const header = { schema: 1, repository, base };
const original = { labels: ['release:minor'], description: 'Исходные метки' };
const journal = { ...header, records: { 'event:1': original } };

interface Commit {
    sha: string;
    tree: { sha: string };
    parents: { sha: string }[];
}

function fixture() {
    const commits = new Map<string, Commit>();
    const trees = new Map<string, object>();
    const blobs = new Map<string, object>();
    const calls: string[] = [];
    const writes: string[] = [];
    const state = {
        head: '',
        intercept: (_operation: string): Response | undefined => undefined,
        lostResponse: false,
        conflicts: 0
    };
    function tree(content: string) {
        const bytes = Buffer.from(content);
        const size = bytes.length;
        const blob = createHash('sha1').update(`blob ${size}\0`).update(bytes).digest('hex');
        blobs.set(blob, { sha: blob, size, encoding: 'base64', content: `${bytes.toString('base64')}\n` });
        const entry = Buffer.concat([Buffer.from('100644 journal.json\0'), Buffer.from(blob, 'hex')]);
        const sha = createHash('sha1').update(`tree ${entry.length}\0`).update(entry).digest('hex');
        const result = { sha, truncated: false, tree: [{ ...file, sha: blob, size }] };
        trees.set(sha, result);
        return result;
    }
    function commit(treeSha: string, parents: string[]) {
        const sha = (commits.size + 1).toString(16).padStart(40, '0');
        const result = { sha, tree: { sha: treeSha }, parents: parents.map(parent => ({ sha: parent })) };
        commits.set(sha, result);
        return result;
    }
    function seed(content = JSON.stringify(journal)) {
        const root = tree(content);
        state.head = commit(root.sha, []).sha;
        return root;
    }
    const reference = () => ({ ref, object: { type: 'commit', sha: state.head } });
    const api = new GitHub(repository, 'fixture', async (url, init) => {
        const path = String(url).replace(`https://api.github.com/repos/${repository}/`, '');
        const operation = `${init?.method} ${path}`;
        calls.push(operation);
        if (init?.method !== 'GET') writes.push(operation);
        const failure = state.intercept(operation);
        if (failure) return failure;
        if (operation === lookup) return Response.json(state.head ? [reference()] : []);
        if (init?.method === 'GET') {
            const sha = path.slice(-40);
            if (path === `git/commits/${sha}`) return Response.json(commits.get(sha));
            if (path === `git/trees/${sha}`) return Response.json(trees.get(sha));
            if (path === `git/blobs/${sha}`) return Response.json(blobs.get(sha));
        }
        const data = JSON.parse(String(init?.body));
        if (operation === 'POST git/trees') {
            expect(data).toEqual({ tree: [{ ...file, content: expect.any(String) }] });
            return Response.json(tree(data.tree[0].content));
        }
        if (operation === 'POST git/commits') {
            expect(trees.has(data.tree)).toBe(true);
            expect(data.parents.length).toBeLessThanOrEqual(1);
            return Response.json(commit(data.tree, data.parents));
        }
        if (operation !== 'POST git/refs' && operation !== update) throw new Error(`Неожиданный запрос: ${operation}`);
        const candidate = commits.get(data.sha);
        if (!candidate) throw new Error('Нет коммита');
        const create = operation === 'POST git/refs';
        expect(data).toEqual(create ? { ref, sha: candidate.sha } : { sha: candidate.sha, force: false });
        if (create) expect(candidate.parents).toEqual([]);
        if (create ? state.head : !state.head || candidate.parents[0]?.sha !== state.head) {
            state.conflicts++;
            return new Response(null, { status: create ? 422 : 409 });
        }
        state.head = candidate.sha;
        return state.lostResponse ? new Response(null, { status: 503 }) : Response.json(reference());
    });
    return { ledger: new ReleaseLedger(api, base), api, seed, state, calls, writes };
}

describe('Границы служебного журнала выпусков', () => {
    test.each(['__proto__', 'constructor', 'event:01', 'plan:0', 'assets:-1', 'done:9007199254740992', 'other:1', 'event:1/x'])(
        'не запрашивает GitHub с ключом %s',
        async key => {
            const { ledger, calls } = fixture();
            await expect(ledger.append(key, true)).rejects.toThrow(/ключ/i);
            expect(calls).toEqual([]);
        }
    );

    test.each([
        '{',
        JSON.stringify({ ...journal, repository: 'other/repo' }),
        JSON.stringify({ ...journal, base: 'c'.repeat(40) }),
        JSON.stringify({ ...journal, schema: 2 }),
        JSON.stringify({ ...journal, extra: true }),
        JSON.stringify({ ...header, records: [] }),
        JSON.stringify({ ...header, records: null }),
        JSON.stringify({ ...header, records: { ['__proto__']: {} } }),
        JSON.stringify({ ...header, records: { 'event:1': 1 } }).replace('"event:1":1', '"event:1":1,"event:1":2')
    ])('не исправляет неизвестный формат или чужой журнал, случай %#', async content => {
        const { ledger, seed, writes } = fixture();
        seed(content);
        await expect(ledger.append('plan:1', {})).rejects.toThrow();
        expect(writes).toEqual([]);
    });

    test.each(['extra', 'symlink', 'truncated', 'size', 'blob', 'commit', 'parent', 'ref', '404'])(
        'не принимает неподтверждённое состояние за пустую ветку: %s',
        async fault => {
            const { ledger, seed, state, writes } = fixture();
            const root = seed();
            state.intercept = operation => {
                if (operation === lookup && fault === 'ref') return Response.json([{ ref: 'refs/heads/main' }]);
                if (operation.startsWith('GET git/commits/') && fault === 'commit') return Response.json({ sha: base });
                if (operation.startsWith('GET git/commits/') && fault === 'parent')
                    return Response.json({ sha: state.head, tree: { sha: root.sha }, parents: [{}] });
                if (operation.startsWith('GET git/blobs/')) {
                    if (fault === '404') return new Response(null, { status: 404 });
                    if (fault === 'blob') {
                        const changed = Buffer.from(JSON.stringify(journal).replace('minor', 'major'));
                        return Response.json({ ...root.tree[0], encoding: 'base64', content: changed.toString('base64') });
                    }
                }
                if (operation === `GET git/trees/${root.sha}`) {
                    if (fault === 'extra') return Response.json({ ...root, tree: [...root.tree, { path: '.github' }] });
                    if (fault === 'symlink') return Response.json({ ...root, tree: [{ ...root.tree[0], mode: '120000' }] });
                    if (fault === 'truncated') return Response.json({ ...root, truncated: true });
                    if (fault === 'size') return Response.json({ ...root, tree: [{ ...root.tree[0], size: 4 * 1024 ** 2 + 1 }] });
                }
                return undefined;
            };
            await expect(ledger.append('plan:1', {})).rejects.toThrow();
            expect(writes).toEqual([]);
        }
    );

    test('не записывает свыше 4 МиБ UTF-8 или отсутствующее значение', async () => {
        const { ledger, writes } = fixture();
        await expect(ledger.append('assets:1', 'я'.repeat(2 * 1024 ** 2))).rejects.toThrow(/4 МиБ/);
        await expect(ledger.append('event:1', undefined)).rejects.toThrow();
        expect(writes).toEqual([]);
    });
});

describe('Добавление записей без перезаписи', () => {
    test('начинает с отдельного корня и не меняет ни метки, ни ложные значения при повторе', async () => {
        const { ledger, writes } = fixture();
        expect(await ledger.read()).toEqual(new Map());
        expect(await ledger.append('event:1', original)).toEqual(original);
        expect(writes).toEqual(['POST git/trees', 'POST git/commits', 'POST git/refs']);
        await ledger.append('plan:1', null);
        await ledger.append('assets:1', false);
        await ledger.append('done:1', 0);
        writes.length = 0;
        expect(await ledger.append('event:1', { labels: ['release:major'] })).toEqual(original);
        expect(await ledger.append('plan:1', true)).toBeNull();
        expect(await ledger.append('assets:1', true)).toBe(false);
        expect(await ledger.append('done:1', true)).toBe(0);
        expect(writes).toEqual([]);
    });

    test.each([false, true])('одновременная запись разных ключей, ветка уже существует: %s', async existing => {
        const { ledger, api, seed, state } = fixture();
        if (existing) seed();
        const other = new ReleaseLedger(api, base);
        const entries = await Promise.all([ledger.append('event:2', 2), other.append('event:3', 3)]);
        expect(entries).toEqual([2, 3]);
        expect(state.conflicts).toBe(1);
        expect(Object.fromEntries(await ledger.read())).toEqual({ ...(existing ? journal.records : {}), 'event:2': 2, 'event:3': 3 });
    });

    test.each([false, true])('при одном ключе оба получают первое значение, ветка уже существует: %s', async existing => {
        const { ledger, api, seed, state, writes } = fixture();
        if (existing) seed();
        const other = new ReleaseLedger(api, base);
        const results = await Promise.all([ledger.append('event:2', original), other.append('event:2', { labels: ['release:major'] })]);
        expect(results).toEqual([original, original]);
        expect(state.conflicts).toBe(1);
        expect(writes).toHaveLength(6);
        expect((await ledger.read()).get('event:2')).toEqual(original);
    });

    test.each([lookup, 'POST git/trees', 'POST git/commits', 'POST git/refs', update])('отказ GitHub: %s', async operation => {
        const { ledger, state, seed, writes, calls } = fixture();
        if (operation === update) seed();
        const before = state.head;
        state.intercept = call => (call === operation ? new Response(null, { status: 403 }) : undefined);
        await expect(ledger.append('event:2', original)).rejects.toThrow(/403/);
        expect(state.head).toBe(before);
        expect(calls.at(-1)).toBe(operation);
        if (operation === lookup) expect(writes).toEqual([]);
    });

    test('после потери ответа сверяет результат на повторном запуске', async () => {
        const { ledger, state, writes } = fixture();
        state.lostResponse = true;
        await expect(ledger.append('event:1', original)).rejects.toThrow(/503/);
        writes.length = 0;
        expect(await ledger.append('event:1', { labels: [] })).toEqual(original);
        expect(writes).toEqual([]);
    });

    test.each(['unchanged', 'missing', 'modified', 'foreign', 'persistent'])('останавливает повтор при конфликте: %s', async fault => {
        const { ledger, state, seed, writes } = fixture();
        seed();
        state.intercept = operation => {
            if (operation !== update) return undefined;
            if (fault === 'missing') state.head = '';
            if (fault === 'modified') seed(JSON.stringify({ ...header, records: { 'event:1': false } }));
            if (fault === 'foreign') seed('{}');
            if (fault === 'persistent') seed();
            return new Response(null, { status: 422 });
        };
        await expect(ledger.append('plan:1', {})).rejects.toThrow();
        expect(writes.filter(call => call === update)).toHaveLength(fault === 'persistent' ? 5 : 1);
        expect(writes).not.toContain('POST git/refs');
    });

    test.each(['POST git/trees', 'POST git/commits', 'POST git/refs'])(
        'не полагается на успешный HTTP-статус без подтверждения: %s',
        async operation => {
            const { ledger, state, writes } = fixture();
            state.intercept = call =>
                call === operation ? Response.json({ sha: base, ref, object: { type: 'commit', sha: base } }) : undefined;
            await expect(ledger.append('event:1', original)).rejects.toThrow();
            expect(writes.at(-1)).toBe(operation);
            expect(state.head).toBe('');
        }
    );
});
