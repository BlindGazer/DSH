import { type GitHub, type Release, sameAssets } from './github-release.ts';
import { checkBodyLength } from './release-notes.ts';
import { stableVersion } from './release-version.ts';

type Asset = Release['assets'][number];

// После 502 GitHub может сохранить пустую запись вместо не принятого им файла.
export function emptyStarter(asset: Asset) {
    return asset.state === 'starter' && asset.size === 0 && (asset.digest === null || asset.digest === undefined);
}

// Вложенный список может быть неполным. Противоречие между двумя чтениями не считаем отсутствием файла.
export async function withAssets(api: GitHub, release: Release, response: Asset[] = []): Promise<Release> {
    const assets = await api.list<Asset>(`releases/${release.id}/assets`);
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    const conflict = new Error(`Противоречивый список архивов ${release.tag_name}`);
    if (
        byId.size !== assets.length ||
        new Set(assets.map(asset => asset.name)).size !== assets.length ||
        assets.some(asset => !Number.isSafeInteger(asset.id) || asset.id < 1)
    )
        throw conflict;
    for (const observed of [release.assets, response]) {
        if (new Set(observed.map(asset => asset.id)).size !== observed.length) throw conflict;
        for (const asset of observed) {
            const listed = byId.get(asset.id);
            if (
                !listed ||
                listed.name !== asset.name ||
                listed.state !== asset.state ||
                listed.size !== asset.size ||
                (listed.digest ?? null) !== (asset.digest ?? null)
            )
                throw conflict;
        }
    }
    return { ...release, assets };
}

async function verify(api: GitHub, release: Release, expected: ReadonlyMap<string, Buffer>) {
    if (!expected.size && !release.assets.length) return;
    if (!(await sameAssets(api, release, expected))) throw new Error(`Не подтверждены состав или SHA-256 архивов ${release.tag_name}`);
}

export function checkStableRelease(release: Release, version: string, notes: string, draft = release.draft, id = release.id) {
    if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        release.id !== id ||
        release.tag_name !== version ||
        // Для существующего тега GitHub игнорирует target_commitish. Цель проверяем по самой ссылке.
        release.name !== version ||
        release.body?.replaceAll('\r\n', '\n') !== notes.replaceAll('\r\n', '\n') ||
        release.prerelease !== false ||
        typeof release.draft !== 'boolean' ||
        release.draft !== draft ||
        (draft && release.immutable)
    )
        throw new Error(`Не подтверждены владелец, описание или статус выпуска ${version}`);
}

export type DraftGuard = (stage: 'create' | 'upload' | 'publish' | 'complete' | 'cleanup') => Promise<void>;

export async function publishDraft(
    api: GitHub,
    version: string,
    after: string,
    notes: string,
    files: ReadonlyMap<string, Buffer>,
    guard: DraftGuard,
    expectedId?: number
): Promise<Release> {
    if (!stableVersion.test(version) || !/^[0-9a-f]{40}$/.test(after) || !notes.trim() || !files.size)
        throw new Error('Нужны стабильный номер, SHA слияния, заметки и проверенные архивы');
    checkBodyLength(notes);

    function checkOwner(release: Release) {
        if (release.draft && release.target_commitish !== after) throw new Error(`Чужой черновик ${version}`);
    }

    const previous = await api.release(version);
    if (expectedId !== undefined && previous?.id !== expectedId) throw new Error(`Изменился идентификатор выпуска ${version}`);

    async function reread(id: number, draft: boolean, expected: ReadonlyMap<string, Buffer>, response: Asset[]) {
        let current = await api.release(version);
        // Новый черновик может быть доступен по ID раньше, чем появится в списке.
        if (!current && draft && !previous) current = await api.request<Release>(`releases/${id}`);
        if (!current) throw new Error(`Исчез выпуск ${version}`);
        checkStableRelease(current, version, notes, draft, id);
        checkOwner(current);
        const release = await withAssets(api, current, response);
        await verify(api, release, expected);
        return release;
    }

    const staged = new Map<string, Buffer>();
    let id: number;
    if (previous) {
        checkStableRelease(previous, version, notes);
        checkOwner(previous);
        const release = await withAssets(api, previous);
        if (!release.draft) {
            await verify(api, release, files);
            await guard('complete');
            return release;
        }
        const pending = release.assets.filter(emptyStarter);
        if (pending.length > 1) throw new Error('Несколько незавершённых загрузок в одном черновике');
        for (const asset of release.assets) {
            const bytes = files.get(asset.name);
            if (!bytes) throw new Error(`Посторонний архив в черновике ${version}: ${asset.name}`);
            if (emptyStarter(asset)) continue;
            staged.set(asset.name, bytes);
        }
        await verify(api, { ...release, assets: release.assets.filter(asset => !emptyStarter(asset)) }, staged);
        id = release.id;
        const starter = pending[0];
        if (starter) {
            await guard('cleanup');
            const current = await api.release(version);
            if (!current) throw new Error('Исчез черновик после незавершённой загрузки');
            checkStableRelease(current, version, notes, true, id);
            checkOwner(current);
            const checked = await withAssets(api, current, release.assets);
            if (
                checked.assets.length !== release.assets.length ||
                !checked.assets.some(asset => asset.id === starter.id && asset.name === starter.name && emptyStarter(asset))
            )
                throw new Error('Изменился остаток загрузки');
            await guard('cleanup');
            await api.request(`releases/assets/${starter.id}`, 'DELETE');
            await reread(id, true, staged, []);
        }
    } else {
        await guard('create');
        const created = await api.request<Release>('releases', 'POST', {
            tag_name: version,
            target_commitish: after,
            name: version,
            body: notes,
            draft: true,
            prerelease: false
        });
        checkStableRelease(created, version, notes, true);
        checkOwner(created);
        if (!Array.isArray(created.assets) || created.assets.length !== 0) throw new Error(`Не подтверждён пустой черновик ${version}`);
        id = created.id;
    }

    // После каждой загрузки сверяем состав того же черновика.
    for (const [name, bytes] of files) {
        if (staged.has(name)) continue;
        await guard('upload');
        const asset = await api.request<Asset>(`releases/${id}/assets?name=${encodeURIComponent(name)}`, 'POST', bytes);
        if (asset.name !== name || asset.state !== 'uploaded') throw new Error(`Не подтверждена загрузка ${name}`);
        staged.set(name, bytes);
        await reread(id, true, staged, [asset]);
    }
    await guard('publish');
    // Проверка и создание тега могли занять время. Не открываем изменённый за это время черновик.
    await reread(id, true, files, []);
    const published = await api.request<Release>(`releases/${id}`, 'PATCH', { draft: false, prerelease: false, make_latest: 'true' });
    checkStableRelease(published, version, notes, false, id);
    return reread(id, false, files, published.assets);
}
