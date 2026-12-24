import { createHash } from 'node:crypto';

export interface Release {
    id: number;
    tag_name: string;
    name: string;
    draft: boolean;
    prerelease: boolean;
    immutable?: boolean;
    body: string | null;
    assets: { id: number; name: string; digest: string | null; state: string }[];
}

export class GitHub {
    readonly repository: string;
    readonly #token: string;
    readonly #fetch: typeof fetch;

    constructor(repository: string, token: string, request = fetch) {
        if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !token) throw new Error('Нужны репозиторий и токен GitHub');
        this.repository = repository;
        this.#token = token;
        this.#fetch = request;
    }

    async request<T>(path: string, method = 'GET', data?: object): Promise<T> {
        const upload = Buffer.isBuffer(data);
        const host = upload ? 'uploads.github.com' : 'api.github.com';
        const response = await this.#fetch(`https://${host}/repos/${this.repository}/${path}`, {
            method,
            redirect: 'error',
            signal: AbortSignal.timeout(60000),
            headers: {
                Authorization: `Bearer ${this.#token}`,
                Accept: 'application/vnd.github+json',
                'Content-Type': upload ? 'application/octet-stream' : 'application/json'
            },
            ...(data === undefined ? {} : { body: upload ? new Uint8Array(data) : JSON.stringify(data) })
        });
        if (!response.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${response.status}`);
        return (response.status === 204 ? undefined : await response.json()) as T;
    }

    // REST может вернуть файл напрямую или перенаправить на временную ссылку хранилища без авторизации.
    async assetMatches(id: number, expected: Buffer): Promise<boolean> {
        if (!Number.isSafeInteger(id) || id < 1) throw new Error('Не подтверждён идентификатор архива');
        const signal = AbortSignal.timeout(60000);
        let response = await this.#fetch(`https://api.github.com/repos/${this.repository}/releases/assets/${id}`, {
            headers: { Authorization: `Bearer ${this.#token}`, Accept: 'application/octet-stream' },
            redirect: 'manual',
            signal
        });
        if (response.status === 302) {
            const target = new URL(response.headers.get('location') ?? '');
            if (target.protocol !== 'https:' || !target.hostname.endsWith('.githubusercontent.com'))
                throw new Error('Неизвестное хранилище GitHub');
            response = await this.#fetch(target, { signal, redirect: 'error' });
        }
        if (response.status !== 200 || !response.body) throw new Error(`Не удалось скачать архив ${id}: HTTP ${response.status}`);
        let offset = 0;
        for await (const chunk of response.body) {
            if (!expected.subarray(offset, offset + chunk.length).equals(chunk)) return false;
            offset += chunk.length;
        }
        return offset === expected.length;
    }

    // Поиск по тегу не видит все черновики. При неоднозначном владельце не меняем ничего.
    async release(tag: string): Promise<Release | undefined> {
        const found: Release[] = [];
        for (let page = 1; ; page++) {
            const releases = await this.request<Release[]>(`releases?per_page=100&page=${page}`);
            found.push(...releases.filter(r => r.tag_name === tag));
            if (found.length > 1) throw new Error(`Несколько выпусков для ${tag}`);
            if (releases.length < 100) return found[0];
        }
    }
}

export async function sameAssets(api: GitHub, release: Release, files: ReadonlyMap<string, Buffer>): Promise<boolean> {
    const assets = new Map(release.assets.map(asset => [asset.name, asset]));
    if (!files.size || assets.size !== files.size || assets.size !== release.assets.length) return false;
    for (const [name, bytes] of files) {
        const asset = assets.get(name);
        if (asset?.state !== 'uploaded') return false;
        if (asset.digest === null || asset.digest === undefined) {
            if (!(await api.assetMatches(asset.id, bytes))) return false;
        } else if (asset.digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`) return false;
    }
    return true;
}
