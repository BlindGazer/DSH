import { describe, expect, test } from 'vitest';
import type { Activity } from './release-history.ts';
import { completeRelease, register, saveAssets, selectRelease } from './release-queue.ts';
import { nextVersion, releaseType } from './release-version.ts';
import type { MergeEvent, StablePlan } from './stable-release.ts';

const repository = 'example/repo';
const sha = (n: number) => n.toString(16).padStart(40, '0');
const rows: Activity[] = [1, 2, 3, 4].map(id => ({
    id,
    ref: 'refs/heads/main',
    before: sha(id),
    after: sha(id + 1),
    activity_type: id === 2 ? 'push' : 'pr_merge'
}));
const events = rows.map(row => ({
    repository,
    after: row.after,
    number: row.id,
    labels: row.id === 1 ? [{ name: 'release:minor' }] : row.id === 3 ? [{ name: 'release:skip' }] : []
}));
const hashes = { 'dsh-core.tgz': '4'.repeat(64), 'dsh-logger.tgz': '5'.repeat(64) };
function required<T>(value: T | undefined): T {
    if (value === undefined) throw new Error('Нет ожидаемой записи');
    return value;
}
const eventA = required(events[0]);

function fixture() {
    const data = new Map<string, unknown>();
    const releases = new Map<string, number>();
    const assigned: string[] = [];
    const state = { latest: '1.1.2', fail: '', confirmations: 0 };
    const ledger = {
        async read() {
            return structuredClone(data);
        },
        async append(key: string, value: unknown) {
            if (key === state.fail) throw new Error(`сбой до записи ${key}`);
            if (!data.has(key)) {
                if (key.startsWith('plan:')) assigned.push((value as StablePlan).version);
                data.set(key, structuredClone(value));
            }
            return structuredClone(data.get(key));
        }
    };
    const queue = {
        ledger,
        repository,
        rows,
        owner: async (row: Activity) => row.id,
        latest: async () => state.latest,
        prepare(event: MergeEvent, before: string, previous: string) {
            return {
                ...event,
                before,
                previous,
                version: required(nextVersion(previous, releaseType(event.labels))),
                snapshot: sha(event.number + 10)
            };
        },
        async confirm(plan: StablePlan, assets: Record<string, string>) {
            expect(assets).toEqual(hashes);
            state.confirmations++;
            return releases.get(plan.version);
        },
        async unused(version: string) {
            if (releases.has(version)) throw new Error('чужой тег');
        }
    };
    const deliver = (number: number) => register(queue, required(events[number - 1]));
    const next = () => selectRelease(queue);
    const finish = async (plan: StablePlan) => {
        await saveAssets(ledger, plan, hashes);
        state.latest = plan.version;
        releases.set(plan.version, plan.number + 100);
        await completeRelease(ledger, plan, plan.number + 100);
    };
    return { queue, next, finish, data, assigned, releases, state, deliver, ledger };
}

describe('Журнал стабильных выпусков', () => {
    test.each([true, false])('повтор публикации после открытия A и потери more до запуска B (done: %s)', async saved => {
        const f = fixture();
        for (const n of [4, 3, 1]) await f.deliver(n);
        const a = required(await f.next()).plan;
        await f.finish(a);
        if (!saved) f.data.delete('done:1');
        expect(await selectRelease(f.queue, a.snapshot)).toEqual({ plan: a, more: true, confirmed: true });
        expect(f.data.get('done:1')).toBe(101);
        expect(f.assigned).toEqual(['1.2.0']);
        const b = required(await f.next()).plan;
        expect(b.version).toBe('1.2.1');
        await f.finish(b);
        expect(await selectRelease(f.queue, b.snapshot)).toEqual({ plan: b, more: false, confirmed: true });
        await expect(selectRelease(f.queue, sha(99))).rejects.toThrow(/сним/);
    });
    test('при 125 закрытых позициях проверяет удалённо последнюю и явно повторённую, остальное сверяет по журналу', async () => {
        const f = fixture();
        f.queue.rows = Array.from({ length: 125 }, (_, i) => ({
            id: i + 1,
            before: sha(i + 1),
            after: sha(i + 2),
            ref: 'refs/heads/main',
            activity_type: 'pr_merge'
        }));
        const owners: number[] = [];
        f.queue.owner = async row => {
            owners.push(row.id);
            return row.id;
        };
        let previous = '1.1.2';
        for (const row of f.queue.rows) {
            const event = { repository, number: row.id, labels: [], after: row.after };
            f.data.set(`event:${row.id}`, { ...event, before: row.before });
            const plan = f.queue.prepare(event, row.before, previous);
            f.data.set(`plan:${row.id}`, plan);
            await f.finish(plan);
            previous = plan.version;
        }
        expect(await selectRelease(f.queue, undefined, 19)).toBeUndefined();
        expect(owners).toEqual([19, 125]);
        expect(f.state.confirmations).toBe(2);
        const old = required(f.queue.rows[10]);
        old.activity_type = 'push';
        await expect(f.next()).rejects.toThrow(/истори/);
    });
    test.each(['134', '143', '314', '341', '413', '431'])('порядок %s: только A и B по истории, а не по приходу', async order => {
        const f = fixture();
        for (const id of order) {
            await f.deliver(Number(id));
            for (;;) {
                let plan: StablePlan | undefined;
                try {
                    plan = (await f.next())?.plan;
                } catch (error) {
                    expect(String(error)).toMatch(/Нет исходного события/);
                    break;
                }
                if (!plan) break;
                await f.finish(plan);
            }
        }
        expect(f.assigned).toEqual(['1.2.0', '1.2.1']);
        expect([...f.releases]).toEqual([
            ['1.2.0', 101],
            ['1.2.1', 104]
        ]);
        expect(await f.next()).toBeUndefined();
    });
    test('не приравнивает пропажу исходного события к push; сверка не перезаписывает исходные данные', async () => {
        const f = fixture();
        f.state.fail = 'event:1';
        await expect(f.deliver(1)).rejects.toThrow(/до записи/);
        await f.deliver(4);
        await f.deliver(3);
        await expect(f.next()).rejects.toThrow(/Нет исходного события.*#1/);
        expect(f.assigned).toEqual([]);
        f.state.fail = '';
        const review = { actor: 'owner', reason: 'Исходное событие сверено' };
        await register(f.queue, { ...eventA, before: sha(1), review });
        expect(f.data.get('event:1')).toMatchObject({ review });
        await register(f.queue, { ...eventA, labels: [{ name: 'release:major' }] });
        expect((await f.next())?.plan.version).toBe('1.2.0');
        await expect(register(f.queue, { ...eventA, before: sha(9), review })).rejects.toThrow();
        await expect(register(f.queue, { ...eventA, before: sha(1), review, labels: [] })).rejects.toThrow();
    });
    test('постоянная ошибка A блокирует B, исходное назначение и хеши сохраняются при повторе', async () => {
        const f = fixture();
        for (const id of [4, 1, 3]) await f.deliver(id);
        const first = required(await f.next());
        expect(first.more).toBe(true);
        expect(first.plan.version).toBe('1.2.0');
        for (let attempt = 0; attempt < 3; attempt++) expect((await f.next())?.plan).toEqual(first.plan);
        await saveAssets(f.ledger, first.plan, hashes);
        await expect(saveAssets(f.ledger, first.plan, { ...hashes, 'dsh-core.tgz': '0'.repeat(64) })).rejects.toThrow(/SHA-256/);
        await register(f.queue, { ...eventA, labels: [{ name: 'release:major' }] });
        expect((await f.next())?.plan).toEqual(first.plan);
        expect(f.assigned).toEqual(['1.2.0']);
        f.state.fail = 'done:1';
        await expect(f.finish(first.plan)).rejects.toThrow(/до записи/);
        f.state.fail = '';
        const next = required(await f.next());
        expect(next.plan.version).toBe('1.2.1');
        expect(next.more).toBe(false);
        await f.finish(next.plan);
        expect(await f.next()).toBeUndefined();
        expect(f.assigned).toEqual(['1.2.0', '1.2.1']);
        f.releases.delete('1.2.1');
        await expect(f.next()).rejects.toThrow();
    });
    test('не назначает поверх противоречия, не использует текущие метки PR, отказывает при подмене записи', async () => {
        const f = fixture();
        expect(await f.deliver(2)).toBe(false);
        await f.deliver(1);
        const planned = required(await f.next()).plan;
        f.data.set('plan:1', { ...planned, version: '3.0.0' });
        await expect(f.next()).rejects.toThrow();
        f.data.set('plan:1', planned);
        f.state.latest = '9.0.0';
        await expect(f.next()).rejects.toThrow();
        expect(f.assigned).toEqual(['1.2.0']);
    });
});
