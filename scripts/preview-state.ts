import { type GitHub, type Release, sameAssets } from './github-release.ts';
import { checkBodyLength } from './release-notes.ts';
import { report } from './release-summary.ts';
import { previewTag, stableVersion } from './release-version.ts';
import { withAssets } from './stable-draft.ts';

const commit = /^(?!0{40}$)[0-9a-f]{40}$/;

function owner(number: number, tag: string) {
    if (!Number.isSafeInteger(number) || number <= 0 || (tag !== `pr-${number}` && previewTag(`feature/${tag}`) !== tag))
        throw new Error('Некорректный номер PR или тег предварительного выпуска');
    return `DSH preview PR #${number}`;
}

interface Ref {
    ref: string;
    object: { type: string; sha: string };
}

async function owned(api: GitHub, number: number, tag: string) {
    const message = owner(number, tag);
    const refs = await api.request<Ref[]>(`git/matching-refs/tags/${tag}`);
    const exact = refs.filter(row => row.ref === `refs/tags/${tag}`);
    const [ref] = exact;
    const release = await api.release(tag);
    const conflict = new Error(`Не подтверждена принадлежность тега и выпуска ${tag} этому PR`);
    if (!ref) {
        if (release) throw conflict;
        return undefined;
    }
    if (exact.length !== 1 || ref.object.type !== 'tag' || !commit.test(ref.object.sha)) throw conflict;
    const annotation = await api.request<{ sha: string; tag: string; message: string; object: Ref['object'] }>(
        `git/tags/${ref.object.sha}`
    );
    if (
        annotation.sha !== ref.object.sha ||
        annotation.tag !== tag ||
        annotation.message.replace(/\r?\n$/, '') !== message ||
        annotation.object.type !== 'commit' ||
        !commit.test(annotation.object.sha)
    )
        throw conflict;
    if (
        release &&
        (!Number.isSafeInteger(release.id) ||
            release.id < 1 ||
            release.prerelease !== true ||
            typeof release.draft !== 'boolean' ||
            release.immutable ||
            release.body?.split(/\r?\n/, 1)[0] !== `<!-- ${message} -->`)
    )
        throw conflict;
    return { oid: ref.object.sha, head: annotation.object.sha, release };
}

export async function removePreview(api: GitHub, number: number, obsolete: () => Promise<boolean>, tag: string) {
    owner(number, tag);
    const changed = () => report(`Очистка \`${tag}\` остановлена: состояние PR изменилось.`);
    try {
        if (!(await obsolete())) return changed();
        const initial = await owned(api, number, tag);
        if (!initial) return report(`Выпуск и тег \`${tag}\` отсутствуют. Удалять нечего.`);
        const attachments = initial.release ? await withAssets(api, initial.release) : undefined;
        const latest = await owned(api, number, tag);
        if (latest?.oid !== initial.oid || latest.release?.id !== initial.release?.id) throw new Error(`Изменился владелец ${tag}`);
        if (!(await obsolete())) return changed();
        if (attachments) {
            await api.request(`releases/${attachments.id}`, 'DELETE');
            report(
                `Удалён ${attachments.draft ? 'черновик' : 'предварительный выпуск'} \`${tag}\` в GitHub Releases. Вложений удалено вместе с ним: ${attachments.assets.length}.`
            );
            const current = await owned(api, number, tag);
            if (!current) return report(`Тег \`${tag}\` уже отсутствует.`);
            if (current.release || current.oid !== initial.oid) throw new Error(`После удаления выпуска изменился владелец ${tag}`);
            if (!(await obsolete())) return changed();
        } else report(`Выпуск \`${tag}\` отсутствует. Остался только тег.`);
        await api.request(`git/refs/tags/${tag}`, 'DELETE');
        report(`Удалён тег \`${tag}\`.`);
    } catch (error) {
        report(`Не удалось завершить очистку \`${tag}\`. Подробности ошибки приведены в журнале шага.`);
        throw error;
    }
}

export async function putPreview(
    api: GitHub,
    number: number,
    head: string,
    version: string,
    notes: string,
    files: ReadonlyMap<string, Buffer>,
    guard: () => Promise<void>,
    tag: string
) {
    const message = owner(number, tag);
    if (
        !commit.test(head) ||
        tag === `pr-${number}` ||
        !version.endsWith(`-${tag}`) ||
        !stableVersion.test(version.slice(0, -tag.length - 1)) ||
        !notes.trim() ||
        !files.size
    )
        throw new Error('Ожидались проверенный коммит, версия ветки, заметки и архивы');
    const body = checkBodyLength(`<!-- ${message} -->\n\n${notes}`);
    const changed = new Error(`Тег или выпуск ${tag} изменился во время публикации`);
    const annotate = async () => {
        const annotation = await api.request<{ sha: string }>('git/tags', 'POST', { tag, message, object: head, type: 'commit' });
        if (!commit.test(annotation.sha)) throw changed;
        return annotation.sha;
    };
    await guard();
    const previous = await owned(api, number, tag);
    if (!previous) {
        const sha = await annotate();
        await guard();
        await api.request('git/refs', 'POST', { ref: `refs/tags/${tag}`, sha });
    }
    const target = await owned(api, number, tag);
    if (!target || (previous ? target.oid !== previous.oid : target.head !== head) || target.release?.id !== previous?.release?.id)
        throw changed;
    await guard();
    const release =
        target.release ??
        (await api.request<Release>('releases', 'POST', {
            tag_name: tag,
            target_commitish: head,
            name: version,
            body,
            draft: true,
            prerelease: true
        }));
    if (!target.release && (!release.draft || !release.prerelease || release.tag_name !== tag || release.body !== body)) throw changed;
    const current = async (oid: string) => {
        const state = await owned(api, number, tag);
        if (
            !state?.release ||
            state.oid !== oid ||
            state.release.id !== release.id ||
            state.head !== (oid === target.oid ? target.head : head)
        )
            throw changed;
        return state.release;
    };
    const before = await withAssets(api, await current(target.oid));
    if (before.assets.some(asset => !files.has(asset.name))) throw new Error(`Посторонний файл в выпуске ${tag}`);
    // Замена файлов не атомарна. При повторе оставляем успешно заменённые и восстанавливаем отсутствующие.
    let uploaded = 0;
    for (const [name, bytes] of files) {
        const asset = before.assets.find(item => item.name === name);
        if (asset && (await sameAssets(api, { ...before, assets: [asset] }, new Map([[name, bytes]])))) continue;
        await current(target.oid);
        await guard();
        if (asset) await api.request(`releases/assets/${asset.id}`, 'DELETE');
        await api.request(`releases/${release.id}/assets?name=${encodeURIComponent(name)}`, 'POST', bytes);
        uploaded++;
    }
    const ready = await withAssets(api, await current(target.oid));
    if (!(await sameAssets(api, ready, files))) throw new Error(`Не подтверждены архивы ${tag}`);
    let oid = target.oid;
    if (target.head !== head) {
        const sha = await annotate();
        if (sha === oid) throw changed;
        await current(oid);
        await guard();
        await api.request(`git/refs/tags/${tag}`, 'PATCH', { sha, force: true });
        oid = sha;
    }
    const updated = await current(oid);
    const edit = updated.draft || updated.name !== version || updated.body !== body;
    if (edit) {
        await guard();
        await api.request(`releases/${release.id}`, 'PATCH', { name: version, body, draft: false, prerelease: true, make_latest: 'false' });
    }
    const published = await withAssets(api, await current(oid));
    if (published.draft || published.name !== version || published.body !== body || !(await sameAssets(api, published, files)))
        throw changed;
    // Дайджест в метаданных GitHub не доказывает, что файл можно скачать по новому адресу.
    const links: string[] = [];
    for (const asset of published.assets) {
        const bytes = files.get(asset.name);
        if (!bytes || !(await api.assetMatches(asset.id, bytes))) throw new Error(`Не подтверждена загрузка ${asset.name}`);
        links.push(await api.verifyDownload(tag, asset.name, bytes));
    }
    await guard();
    const result =
        !target.release || target.release.draft ? 'опубликован' : edit || uploaded || target.head !== head ? 'обновлён' : 'уже актуален';
    report(
        `Предварительный выпуск \`${version}\` ${result} в GitHub Releases. Тег \`${tag}\` указывает на коммит \`${head.slice(0, 12)}\`.`
    );
    report(`Архивы \`.tgz\` - загружено в этом запуске: ${uploaded}, проверено по публичным ссылкам: ${links.length}.`);
    for (const link of links) report(link);
    // Старый адрес можно удалить, только пока доступны те же выпуск, тег и проверенные файлы.
    return async () => {
        const live = await withAssets(api, await current(oid), published.assets);
        if (live.draft || live.body !== body || live.name !== version || live.assets.length !== files.size) throw changed;
        await guard();
    };
}
