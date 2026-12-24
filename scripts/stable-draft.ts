import { type GitHub, type Release, sameAssets } from './github-release.ts';
import { checkBodyLength } from './release-notes.ts';
import { stableVersion } from './release-version.ts';

type Asset = Release['assets'][number];

// Вложенный список может быть неполным. Противоречие между двумя чтениями не считаем отсутствием файла.
async function withAssets(api: GitHub, release: Release, response: Asset[] = []): Promise<Release> {
    const assets = await api.list<Asset>(`releases/${release.id}/assets`);
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    const conflict = new Error(`Противоречивый список архивов ${release.tag_name}`);
    if (byId.size !== assets.length || assets.some(asset => !Number.isSafeInteger(asset.id) || asset.id < 1)) throw conflict;
    for (const observed of [release.assets, response]) {
        if (new Set(observed.map(asset => asset.id)).size !== observed.length) throw conflict;
        for (const asset of observed) {
            const listed = byId.get(asset.id);
            if (!listed || listed.name !== asset.name || listed.state !== asset.state || (listed.digest ?? null) !== (asset.digest ?? null))
                throw conflict;
        }
    }
    return { ...release, assets };
}

async function verify(api: GitHub, release: Release, expected: ReadonlyMap<string, Buffer>) {
    if (!expected.size && !release.assets.length) return;
    if (!(await sameAssets(api, release, expected))) throw new Error(`Не подтверждены состав или SHA-256 архивов ${release.tag_name}`);
}

export async function publishDraft(
    api: GitHub,
    version: string,
    snapshot: string,
    notes: string,
    files: ReadonlyMap<string, Buffer>,
    guard: (stage: 'create' | 'upload' | 'publish' | 'complete') => Promise<void>
): Promise<Release> {
    if (!stableVersion.test(version) || !/^[0-9a-f]{40}$/.test(snapshot) || !notes.trim() || !files.size)
        throw new Error('Нужны стабильный номер, SHA снимка, заметки и проверенные архивы');
    checkBodyLength(notes);

    function check(release: Release, draft = release.draft, id = release.id) {
        if (
            !Number.isSafeInteger(id) ||
            id < 1 ||
            release.id !== id ||
            release.tag_name !== version ||
            // Для существующего тега GitHub игнорирует target_commitish. Снимок доказывает guard по Git-объекту.
            release.name !== version ||
            release.body !== notes ||
            release.prerelease !== false ||
            typeof release.draft !== 'boolean' ||
            release.draft !== draft ||
            (draft && release.immutable)
        )
            throw new Error(`Не подтверждены владелец, снимок, описание или статус выпуска ${version}`);
    }

    async function reread(id: number, draft: boolean, expected: ReadonlyMap<string, Buffer>, response: Asset[]) {
        const current = await api.release(version);
        if (!current) throw new Error(`Исчез выпуск ${version}`);
        check(current, draft, id);
        const release = await withAssets(api, current, response);
        await verify(api, release, expected);
        return release;
    }

    const previous = await api.release(version);
    const staged = new Map<string, Buffer>();
    let id: number;
    if (previous) {
        check(previous);
        const release = await withAssets(api, previous);
        if (!release.draft) {
            await verify(api, release, files);
            await guard('complete');
            return release;
        }
        for (const asset of release.assets) {
            const bytes = files.get(asset.name);
            if (!bytes) throw new Error(`Посторонний архив в черновике ${version}: ${asset.name}`);
            staged.set(asset.name, bytes);
        }
        await verify(api, release, staged);
        id = release.id;
    } else {
        await guard('create');
        const created = await api.request<Release>('releases', 'POST', {
            tag_name: version,
            target_commitish: snapshot,
            name: version,
            body: notes,
            draft: true,
            prerelease: false
        });
        check(created, true);
        id = created.id;
        await reread(id, true, staged, created.assets);
    }

    // После каждого изменения ещё раз доказываем точный состав того же черновика, в том числе перед открытием.
    for (const [name, bytes] of files) {
        if (staged.has(name)) continue;
        await guard('upload');
        const asset = await api.request<Asset>(`releases/${id}/assets?name=${encodeURIComponent(name)}`, 'POST', bytes);
        if (asset.name !== name || asset.state !== 'uploaded') throw new Error(`Не подтверждена загрузка ${name}`);
        staged.set(name, bytes);
        await reread(id, true, staged, [asset]);
    }
    await guard('publish');
    const published = await api.request<Release>(`releases/${id}`, 'PATCH', { draft: false, prerelease: false, make_latest: 'true' });
    check(published, false, id);
    return reread(id, false, files, published.assets);
}
