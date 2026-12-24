import { type GitHub, type Release, sameAssets } from './github-release.ts';
import { checkBodyLength } from './release-notes.ts';

function identity(number: number) {
    if (!Number.isSafeInteger(number) || number <= 0) throw new Error('Некорректный номер PR');
    return { tag: `pr-${number}`, message: `DSH preview PR #${number}` };
}

interface Ref {
    ref: string;
    object: { type: string; sha: string };
}

async function owned(api: GitHub, number: number) {
    const { tag, message } = identity(number);
    const refs = await api.request<Ref[]>(`git/matching-refs/tags/${tag}`);
    const ref = refs.find(row => row.ref === `refs/tags/${tag}`);
    const release = await api.release(tag);
    const conflict = new Error(`Не подтверждена принадлежность изменяемого тега и выпуска ${tag} этому PR`);
    if (!ref) {
        if (release) throw conflict;
        return undefined;
    }
    if (ref.object.type !== 'tag' || !/^[0-9a-f]{40}$/.test(ref.object.sha)) throw conflict;
    const annotation = await api.request<{ tag: string; message: string; object: Ref['object'] }>(`git/tags/${ref.object.sha}`);
    if (
        annotation.tag !== tag ||
        annotation.message.replace(/\r?\n$/, '') !== message ||
        annotation.object.type !== 'commit' ||
        !/^[0-9a-f]{40}$/.test(annotation.object.sha)
    )
        throw conflict;
    if (
        release &&
        (!Number.isSafeInteger(release.id) ||
            release.id < 1 ||
            release.prerelease !== true ||
            release.immutable ||
            release.body?.split(/\r?\n/, 1)[0] !== `<!-- ${message} -->`)
    )
        throw conflict;
    return { oid: ref.object.sha, head: annotation.object.sha, release };
}

export async function removePreview(api: GitHub, number: number, obsolete: () => Promise<boolean>) {
    const { tag } = identity(number);
    if (!(await obsolete())) return;
    const initial = await owned(api, number);
    if (!initial) return;
    const latest = await owned(api, number);
    if (latest?.oid !== initial.oid || latest.release?.id !== initial.release?.id) throw new Error(`Изменился владелец ${tag}`);
    if (!(await obsolete())) return;
    if (initial.release) {
        await api.request(`releases/${initial.release.id}`, 'DELETE');
        const current = await owned(api, number);
        if (!current || current.release || current.oid !== initial.oid || !(await obsolete())) return;
    }
    await api.request(`git/refs/tags/${tag}`, 'DELETE');
}

export async function putPreview(
    api: GitHub,
    number: number,
    head: string,
    version: string,
    notes: string,
    files: ReadonlyMap<string, Buffer>,
    guard: () => Promise<void>
) {
    const { tag, message } = identity(number);
    const name = `PR #${number} · ${version}`;
    const body = checkBodyLength(`<!-- ${message} -->\n\n${notes || `https://github.com/${api.repository}/pull/${number}`}`);
    const matches = async (release: Release) =>
        release.tag_name === tag && release.name === name && release.body === body && release.prerelease && sameAssets(api, release, files);
    await guard();
    const previous = await owned(api, number);
    if (previous?.head === head && previous.release && !previous.release.draft && (await matches(previous.release))) return;
    // Не заменяем архивы по одному в видимом выпуске. На время замены адрес может быть недоступен.
    if (previous?.release) {
        const latest = await owned(api, number);
        if (latest?.oid !== previous.oid || latest.release?.id !== previous.release.id) throw new Error(`Изменился владелец ${tag}`);
        await guard();
        await api.request(`releases/${previous.release.id}`, 'DELETE');
    }
    if (previous?.head !== head) {
        const annotation = await api.request<{ sha: string }>('git/tags', 'POST', { tag, message, object: head, type: 'commit' });
        const current = await owned(api, number);
        if (current?.oid !== previous?.oid || current?.release) throw new Error(`Тег ${tag} изменился во время публикации`);
        await guard();
        if (current) await api.request(`git/refs/tags/${tag}`, 'PATCH', { sha: annotation.sha, force: true });
        else await api.request('git/refs', 'POST', { ref: `refs/tags/${tag}`, sha: annotation.sha });
    }
    const target = await owned(api, number);
    if (target?.head !== head || target.release) throw new Error(`Не подтверждён тег ${tag} перед созданием черновика`);
    await guard();
    const draft = await api.request<Release>('releases', 'POST', {
        tag_name: tag,
        target_commitish: head,
        name,
        body,
        draft: true,
        prerelease: true
    });
    if (!draft.draft || !draft.prerelease || draft.tag_name !== tag || draft.body !== body)
        throw new Error('GitHub не подтвердил черновик');
    for (const [asset, bytes] of files) await api.request(`releases/${draft.id}/assets?name=${encodeURIComponent(asset)}`, 'POST', bytes);
    const ready = await owned(api, number);
    if (ready?.head !== head || !ready.release?.draft || ready.release.id !== draft.id || !(await matches(ready.release)))
        throw new Error(`Не подтверждены SHA, описание или архивы ${tag}`);
    await guard();
    const published = await api.request<Release>(`releases/${draft.id}`, 'PATCH', { draft: false, prerelease: true, make_latest: 'false' });
    if (published.draft || !(await matches(published))) throw new Error(`GitHub не подтвердил Pre-release ${tag}`);
    for (const asset of files.keys()) console.log(`https://github.com/${api.repository}/releases/download/${tag}/${asset}`);
}
