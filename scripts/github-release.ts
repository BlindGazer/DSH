import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Встроенному токену не выдать Workflows: write даже для выпуска с существующим тегом.
export function checkWorkflowAccess(base: string, target: string, cwd: string) {
    if (![base, target].every(sha => /^[0-9a-f]{40}$/.test(sha))) throw new Error('Не удалось сравнить цели выпуска');
    const changed = execFileSync(
        'git',
        [
            '--no-replace-objects',
            'diff-tree',
            '-r',
            '--no-renames',
            '--name-only',
            '--diff-filter=AMT',
            base,
            target,
            '--',
            '.github/workflows/'
        ],
        { cwd }
    );
    if (changed.length)
        throw new Error('Цель меняет GitHub Actions относительно main. У GITHUB_TOKEN нет права Workflows: write. Публикация остановлена');
}

export interface Release {
    id: number;
    target_commitish: string;
    tag_name: string;
    name: string;
    draft: boolean;
    prerelease: boolean;
    immutable?: boolean;
    published_at?: string | null;
    body: string | null;
    assets: { id: number; name: string; digest: string | null; state: string; size?: number; created_at?: string }[];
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
        return (await this.response(path, method, data)).value as T;
    }

    async response(path: string, method = 'GET', data?: object) {
        const upload = Buffer.isBuffer(data);
        const host = upload ? 'uploads.github.com' : 'api.github.com';
        const response = await this.#fetch(`https://${host}/repos/${this.repository}${path ? `/${path}` : ''}`, {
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
        if (response.status === 202 && method === 'POST' && /^actions\/runs\/\d+\/cancel$/.test(path)) {
            return { value: undefined, link: null };
        }
        return { value: (response.status === 204 ? undefined : await response.json()) as unknown, link: response.headers.get('link') };
    }

    assetBytes(id: number): Promise<Buffer> {
        if (!Number.isSafeInteger(id) || id < 1) throw new Error('Не подтверждён идентификатор архива');
        return this.#download(`https://api.github.com/repos/${this.repository}/releases/assets/${id}`, {
            Authorization: `Bearer ${this.#token}`,
            Accept: 'application/octet-stream'
        });
    }

    private downloadAddress(tag: string, name: string) {
        if (!/^dsh-[a-z0-9-]+\.tgz$/.test(name)) throw new Error('Неверное имя архива');
        return `https://github.com/${this.repository}/releases/download/${encodeURIComponent(tag)}/${name}`;
    }

    publicAssetBytes(tag: string, name: string) {
        return this.#download(this.downloadAddress(tag, name), {});
    }

    async verifyDownload(tag: string, name: string, expected: Buffer) {
        const address = this.downloadAddress(tag, name);
        if (!(await this.#download(address, {})).equals(expected)) throw new Error(`Содержимое по ссылке ${address} отличается от выпуска`);
        return address;
    }

    // Токен нужен только API, но не публичному адресу или временному хранилищу.
    async #download(address: string, headers: Record<string, string>): Promise<Buffer> {
        const signal = AbortSignal.timeout(60000);
        let response = await this.#fetch(address, {
            headers,
            redirect: 'manual',
            signal
        });
        if (response.status === 302) {
            const target = new URL(response.headers.get('location') ?? '');
            if (target.protocol !== 'https:' || !target.hostname.endsWith('.githubusercontent.com'))
                throw new Error('Неизвестное хранилище GitHub');
            response = await this.#fetch(target, { signal, redirect: 'error' });
        }
        if (response.status !== 200 || !response.body) throw new Error(`Не удалось скачать архив ${address}: HTTP ${response.status}`);
        const chunks: Uint8Array[] = [];
        let offset = 0;
        for await (const chunk of response.body) {
            offset += chunk.length;
            if (offset > 16 * 1024 * 1024) throw new Error(`Архив ${address} превышает 16 МиБ`);
            chunks.push(chunk);
        }
        return Buffer.concat(chunks);
    }

    async assetHash(id: number): Promise<string> {
        return createHash('sha256')
            .update(await this.assetBytes(id))
            .digest('hex');
    }

    async assetMatches(id: number, expected: Buffer) {
        return (await this.assetHash(id)) === createHash('sha256').update(expected).digest('hex');
    }

    async list<T>(path: string): Promise<T[]> {
        const all: T[] = [];
        for (let page = 1; ; page++) {
            const { value, link } = await this.response(`${path}?per_page=100&page=${page}`);
            if (!Array.isArray(value)) throw new Error(`Нет списка ${path}`);
            all.push(...value);
            const next = link?.split(',').find(part => /;\s*rel="next"/.test(part));
            if (!next && value.length < 100) return all;
            if (next) {
                const url = new URL(/<([^>]+)>/.exec(next)?.[1] ?? '');
                if (!value.length || url.origin !== 'https://api.github.com' || url.searchParams.get('page') !== String(page + 1))
                    throw new Error(`Разрыв страниц ${path}`);
            }
        }
    }

    // Поиск по тегу не видит все черновики. При неоднозначном владельце не меняем ничего.
    async release(tag: string): Promise<Release | undefined> {
        const releases = await this.list<Release>('releases');
        if (releases.some(item => !item || typeof item.tag_name !== 'string' || !item.tag_name)) throw new Error('Нет тега выпуска');
        const found = releases.filter(release => release.tag_name === tag);
        if (found.length > 1) throw new Error(`Несколько выпусков для ${tag}`);
        return found[0];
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
