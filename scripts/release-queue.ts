import { isDeepStrictEqual } from 'node:util';
import type { Activity } from './release-history.ts';
import { labelDigest, nextVersion, releaseType } from './release-version.ts';
import { commitId, type MergeEvent, type StablePlan } from './stable-release.ts';

export interface Ledger {
    read(): Promise<Map<string, unknown>>;
    append(key: string, value: unknown): Promise<unknown>;
}

interface Source extends MergeEvent {
    before?: string;
    review?: { actor: string; reason: string };
}

interface History {
    repository: string;
    rows: Activity[];
    ledger: Ledger;
    owner(row: Activity): Promise<number | undefined>;
}

interface Queue extends History {
    latest(): Promise<string>;
    unused(version: string): Promise<void>;
    prepare(event: MergeEvent, before: string, previous: string): StablePlan | undefined;
    confirm(plan: StablePlan, assets: Record<string, string>): Promise<number | undefined>;
}

function original(value: unknown, repository: string, number: number, row: Activity): MergeEvent {
    if (!value)
        throw new Error(
            `Нет исходного события PR #${number}: main ${row.before}..${row.after}. Повторите исходный запуск или зарегистрируйте сверку.`
        );
    const saved = value as Source;
    if (saved.repository !== repository || saved.number !== number || saved.before !== row.before || saved.after !== row.after)
        throw new Error(`Запись PR #${number} противоречит истории main`);
    labelDigest(saved.labels);
    return { repository, number, after: row.after, labels: saved.labels };
}

// Независимая регистрация. Никогда не берём метки из текущего состояния PR.
export async function register(history: History, event: Source): Promise<boolean> {
    if (event.repository !== history.repository) throw new Error('Событие чужого репозитория');
    const row = history.rows.find(item => item.after === event.after);
    if (!row || (event.review && event.before !== row.before))
        throw new Error(`Не подтверждены границы main для PR #${event.number}: ${event.after}`);
    if (row.activity_type === 'push' || (await history.owner(row)) !== event.number) {
        if (event.review) throw new Error('Ручная сверка не подтверждает прямого владельца');
        return false;
    }
    const digest = labelDigest(event.labels);
    const record = { ...event, before: row.before, labels: event.labels.map(({ name }) => ({ name })) };
    const stored = await history.ledger.append(`event:${event.number}`, record);
    const first = original(stored, event.repository, event.number, row);
    if (labelDigest(first.labels) !== digest) {
        if (event.review) throw new Error('Нельзя заменить зарегистрированные метки ручной сверкой');
        console.log(`PR #${event.number}: используются метки первой регистрации`);
    }
    return true;
}

async function persist(ledger: Ledger, key: string, value: unknown) {
    if (!isDeepStrictEqual(await ledger.append(key, value), value))
        throw new Error(`Противоречие записи ${key}. Проверьте версию, владельца и SHA-256`);
}

export async function saveAssets(ledger: Ledger, plan: StablePlan, hashes: Record<string, string>) {
    await persist(ledger, `assets:${plan.number}`, hashes);
}

export async function completeRelease(ledger: Ledger, plan: StablePlan, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Отсутствует идентификатор опубликованного выпуска');
    await persist(ledger, `done:${plan.number}`, id);
}

// Проверяем всю цепочку от исходного SHA. Не допускаем, чтобы уже зарегистрированное
// слияние исчезло из истории или внезапно стало прямым push при повторном чтении.
function indexHistory(merges: Activity[], records: Map<string, unknown>) {
    const history = new Map(merges.map((row, index) => [row.after, { row, index }]));
    const owners = new Map<string, number>();
    let lastDone = -1;
    for (const [key, value] of records) {
        const number = Number(key.split(':')[1]);
        if (!records.has(`event:${number}`)) throw new Error(`Утрачено событие PR #${number}`);
        if (!key.startsWith('event:')) continue;
        const event = value as Source;
        const position = history.get(event?.after);
        if (!position || position.row.before !== event.before || event.number !== number || owners.has(event.after))
            throw new Error(`Запись PR #${number} противоречит истории main`);
        owners.set(event.after, number);
        if (records.has(`done:${number}`)) lastDone = Math.max(lastDone, position.index);
    }
    return { owners, lastDone };
}

// Завершённый префикс проверяем по защищённому журналу и истории. Снова читаем GitHub
// для последнего выпуска, явно повторённого PR и любой незакрытой позиции.
export async function selectRelease(
    queue: Queue,
    expectedSnapshot?: string,
    audit?: number
): Promise<{ plan: StablePlan; more: boolean; confirmed?: true } | undefined> {
    const records = await queue.ledger.read();
    let previous: string | undefined;
    const merges = queue.rows.filter(row => row.activity_type !== 'push');
    const { owners, lastDone } = indexHistory(merges, records);
    for (const [index, row] of merges.entries()) {
        const saved = owners.get(row.after);
        const replay =
            expectedSnapshot !== undefined && (records.get(`plan:${saved}`) as StablePlan | undefined)?.snapshot === expectedSnapshot;
        const archived = index < lastDone && saved !== undefined && saved !== audit && !replay;
        const number = archived ? saved : await queue.owner(row);
        if (!number) throw new Error(`Не определён владелец main ${row.before}..${row.after}`);
        if (saved !== undefined && saved !== number) throw new Error(`Сменился владелец обновления main ${row.after}`);
        const event = original(records.get(`event:${number}`), queue.repository, number, row);
        const key = `plan:${number}`;
        const assigned = records.get(key) as StablePlan | undefined;
        const assets = records.get(`assets:${number}`) as Record<string, string> | undefined;
        const done = records.get(`done:${number}`);
        if (releaseType(event.labels) === 'skip') {
            if (assigned !== undefined || assets !== undefined || done !== undefined)
                throw new Error(`У пропущенного PR #${number} есть назначение`);
            continue;
        }
        if (index <= lastDone && (!assigned || !assets || !Number.isSafeInteger(done) || Number(done) < 1))
            throw new Error(`Неполная история завершённых выпусков у PR #${number}`);
        if (!assigned) {
            if (expectedSnapshot) throw new Error(`Нет назначения для собранного снимка ${expectedSnapshot}`);
            if (records.has(key) || assets !== undefined || done !== undefined) throw new Error(`Утрачено назначение PR #${number}`);
            const latest = await queue.latest();
            if (previous && previous !== latest) throw new Error(`Последний выпуск ${latest} не совпадает с журналом ${previous}`);
            previous = latest;
        } else if (!commitId.test(assigned.snapshot) || (previous && previous !== assigned.previous))
            throw new Error(`Нарушен порядок версий для PR #${number}`);
        const base = assigned ? assigned.previous : previous;
        if (!base) throw new Error(`Нет исходной версии для PR #${number}`);
        if (archived && assigned) {
            const version = nextVersion(base, releaseType(event.labels));
            if (
                !isDeepStrictEqual(assigned, { ...event, before: row.before, previous: base, version, snapshot: assigned.snapshot }) ||
                !assets ||
                !Object.keys(assets).length ||
                Object.values(assets).some(hash => !/^[a-f0-9]{64}$/.test(hash))
            )
                throw new Error(`Противоречие завершённого выпуска PR #${number}`);
            previous = version;
            continue;
        }
        const plan = queue.prepare(event, row.before, base);
        if (!plan || (assigned && !isDeepStrictEqual(assigned, plan))) throw new Error(`Неверный снимок или назначение PR #${number}`);
        if (assets !== undefined) {
            const published = await queue.confirm(plan, assets);
            if (done !== undefined && (!published || done !== published))
                throw new Error(`Не подтверждён завершённый выпуск ${plan.version}`);
            if (published) {
                if (done === undefined) {
                    if ((await queue.latest()) !== plan.version) throw new Error(`Не подтверждён последний выпуск ${plan.version}`);
                    await completeRelease(queue.ledger, plan, published);
                }
                // При потере выхода more повтор издателя подтверждает именно свой снимок.
                // Назначать следующую версию может только новый проход планирования.
                if (replay) {
                    if (index === lastDone && (await queue.latest()) !== plan.version)
                        throw new Error(`Последний выпуск не совпадает с журналом ${plan.version}`);
                    return { plan, more: index + 1 < merges.length, confirmed: true };
                }
                previous = plan.version;
                continue;
            }
        } else {
            if (done !== undefined) throw new Error(`В журнале нет SHA-256 для ${plan.version}`);
            await queue.unused(plan.version);
        }
        if (expectedSnapshot && plan.snapshot !== expectedSnapshot) throw new Error(`Очередь ожидает другой снимок: ${plan.snapshot}`);
        if (assigned && (await queue.latest()) !== plan.previous) throw new Error(`Изменился предыдущий выпуск для ${plan.version}`);
        if (!assigned) await persist(queue.ledger, key, plan);
        return { plan, more: index + 1 < merges.length };
    }
    if (expectedSnapshot) throw new Error(`В журнале нет снимка ${expectedSnapshot}`);
    if (previous && (await queue.latest()) !== previous) throw new Error(`Последний выпуск не совпадает с журналом ${previous}`);
    return undefined;
}
