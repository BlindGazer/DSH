import { createHash } from 'node:crypto';
import type { GitHub } from './github-release.ts';

const branch = 'heads/dsh-release-ledger';
const ref = `refs/${branch}`;
const file = { path: 'journal.json', mode: '100644', type: 'blob' };
const maxBytes = 4 * 1024 ** 2;

interface Reference {
    ref: string;
    object: { type: string; sha: string };
}

interface Commit {
    sha: string;
    tree: { sha: string };
    parents: { sha: string }[];
}

interface Tree {
    sha: string;
    truncated: boolean;
    tree: (typeof file & { sha: string; size: number })[];
}

interface BlobData {
    sha: string;
    encoding: string;
    content: string;
    size: number;
}

interface Journal {
    schema: number;
    repository: string;
    base: string;
    records: Record<string, unknown>;
}

function checkSha(sha: string) {
    if (typeof sha !== 'string' || !/^(?!0{40}$)[a-f0-9]{40}$/.test(sha)) throw new Error('Не подтверждён SHA журнала выпусков');
}

function checkKey(key: string) {
    const match = typeof key === 'string' && /^(?:event|plan|assets|done):([1-9]\d*)$/.exec(key);
    if (!match || !Number.isSafeInteger(Number(match[1]))) throw new Error('Недопустимый ключ журнала выпусков');
}

function head(reference: Reference | undefined) {
    if (reference?.ref !== ref || reference.object?.type !== 'commit') throw new Error(`Чужая ссылка вместо ${ref}`);
    checkSha(reference.object.sha);
    return reference.object.sha;
}

// Сверяем Git ID с самими байтами, в том числе до привязки новой версии к ветке.
function objects(bytes: Buffer) {
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest();
    const entry = Buffer.concat([Buffer.from(`${file.mode} ${file.path}\0`), blob]);
    const tree = createHash('sha1').update(`tree ${entry.length}\0`).update(entry).digest('hex');
    return { blob: blob.toString('hex'), tree };
}

function parse(bytes: Buffer, repository: string, base: string) {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    let data: Journal;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error('Повреждён JSON журнала выпусков');
    }
    // Только собственный компактный JSON: после разбора дубли ключей уже неразличимы.
    if (
        data?.schema !== 1 ||
        data.repository !== repository ||
        data.base !== base ||
        Object.keys(data).length !== 4 ||
        !data.records ||
        typeof data.records !== 'object' ||
        Array.isArray(data.records) ||
        JSON.stringify(data) !== text
    )
        throw new Error('Чужой журнал выпусков или неизвестный формат');
    const records = new Map(Object.entries(data.records));
    for (const key of records.keys()) checkKey(key);
    return records;
}

export class ReleaseLedger {
    readonly #api: GitHub;
    readonly #base: string;

    constructor(api: GitHub, base: string) {
        checkSha(base);
        this.#api = api;
        this.#base = base;
    }

    async read(): Promise<Map<string, unknown>> {
        return (await this.#snapshot()).records;
    }

    async #snapshot() {
        const refs = await this.#api.request<Reference[]>(`git/matching-refs/${branch}`);
        if (!Array.isArray(refs) || refs.length > 1) throw new Error(`Неоднозначная ссылка ${ref}`);
        if (refs.length === 0) return { sha: undefined, records: new Map<string, unknown>() };
        const sha = head(refs[0]);
        const commit = await this.#api.request<Commit>(`git/commits/${sha}`);
        if (commit.sha !== sha || !Array.isArray(commit.parents) || commit.parents.length > 1 || commit.parents[0]?.sha === sha)
            throw new Error('Не подтверждён коммит журнала выпусков');
        for (const parent of commit.parents) checkSha(parent.sha);
        checkSha(commit.tree.sha);
        const root = await this.#api.request<Tree>(`git/trees/${commit.tree.sha}`);
        const entry = root.tree?.[0];
        if (
            root.sha !== commit.tree.sha ||
            root.truncated !== false ||
            !Array.isArray(root.tree) ||
            root.tree.length !== 1 ||
            entry?.path !== file.path ||
            entry.mode !== file.mode ||
            entry.type !== file.type
        )
            throw new Error(`В ${ref} ожидается только ${file.path}`);
        checkSha(entry.sha);
        if (!Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > maxBytes) throw new Error('Ожидается журнал до 4 МиБ');
        const blob = await this.#api.request<BlobData>(`git/blobs/${entry.sha}`);
        if (blob.sha !== entry.sha || blob.encoding !== 'base64' || blob.size !== entry.size || typeof blob.content !== 'string')
            throw new Error('Не подтверждены данные журнала выпусков');
        const encoded = blob.content.replace(/[\r\n]/g, '');
        const bytes = Buffer.from(encoded, 'base64');
        const ids = objects(bytes);
        if (bytes.length !== entry.size || bytes.toString('base64') !== encoded || ids.blob !== entry.sha || ids.tree !== root.sha)
            throw new Error('Повреждены данные журнала выпусков');
        return { sha, records: parse(bytes, this.#api.repository, this.#base) };
    }

    async #commit(parent: string | undefined, content: string, key: string) {
        const bytes = Buffer.from(content);
        if (bytes.length > maxBytes) throw new Error('Журнал выпусков превышает 4 МиБ');
        const tree = await this.#api.request<Tree>('git/trees', 'POST', { tree: [{ ...file, content }] });
        if (tree.sha !== objects(bytes).tree) throw new Error('Не подтверждено новое дерево журнала выпусков');
        const commit = await this.#api.request<Commit>('git/commits', 'POST', {
            message: `DSH release ledger: ${key}`,
            tree: tree.sha,
            parents: parent ? [parent] : []
        });
        checkSha(commit.sha);
        if (
            commit.tree.sha !== tree.sha ||
            !Array.isArray(commit.parents) ||
            commit.parents.length !== (parent ? 1 : 0) ||
            commit.parents[0]?.sha !== parent ||
            commit.sha === parent
        )
            throw new Error('Не подтверждён новый коммит журнала выпусков');
        return commit.sha;
    }

    async append(key: string, value: unknown): Promise<unknown> {
        checkKey(key);
        let current = await this.#snapshot();
        for (let attempt = 0; ; attempt++) {
            if (current.records.has(key)) return current.records.get(key);
            if (attempt === 5) throw new Error(`Не удалось дополнить ${ref} после 5 попыток`);
            const records = { ...Object.fromEntries(current.records), [key]: value };
            const content = JSON.stringify({ schema: 1, repository: this.#api.repository, base: this.#base, records });
            const stored: unknown = JSON.parse(content).records[key];
            if (stored === undefined) throw new Error('Запись журнала должна содержать значение JSON');
            const sha = await this.#commit(current.sha, content, key);
            const path = current.sha ? `git/refs/${branch}` : 'git/refs';
            const method = current.sha ? 'PATCH' : 'POST';
            try {
                const result = await this.#api.request<Reference>(path, method, current.sha ? { sha, force: false } : { sha, ref });
                if (head(result) !== sha) throw new Error(`Не подтверждено обновление ${ref}`);
                return stored;
            } catch (error) {
                // 422 возможен и при ошибке валидации. Повторяем только при подтверждённом продвижении ветки.
                if (!(error instanceof Error) || ![409, 422].some(status => error.message === `GitHub ${method} ${path}: HTTP ${status}`))
                    throw error;
                const next = await this.#snapshot();
                if (!next.sha || next.sha === current.sha) throw error;
                for (const [id, previous] of current.records) {
                    if (JSON.stringify(next.records.get(id)) !== JSON.stringify(previous))
                        throw new Error(`Изменена запись журнала ${id}`, { cause: error });
                }
                current = next;
            }
        }
    }
}
