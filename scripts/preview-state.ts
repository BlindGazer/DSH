import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { type GitHub, type Release, sameAssets } from './github-release.ts';
import { checkBodyLength } from './release-notes.ts';
import { report } from './release-summary.ts';
import { previewTag, stableVersion } from './release-version.ts';
import { emptyStarter, withAssets } from './stable-draft.ts';

const commit = /^(?!0{40}$)[0-9a-f]{40}$/;
const archive = /^dsh-[a-z0-9-]+\.tgz$/;
const text = (body: string | null) => body?.replaceAll('\r\n', '\n');

function owner(number: number, tag: string) {
    if (!Number.isSafeInteger(number) || number <= 0 || previewTag(`feature/${tag}`) !== tag)
        throw new Error('Некорректный номер запроса или тег предварительного выпуска');
    return `DSH preview PR #${number}`;
}

interface Ref {
    ref: string;
    object: { type: string; sha: string };
}

// При задержке видимости повторяем только чтение. Ошибка записи требует новой сверки всего состояния.
async function visible<T>(read: () => Promise<T | undefined>, failure: string): Promise<T> {
    for (const wait of [0, 250, 750]) {
        if (wait) await delay(wait);
        try {
            const result = await read();
            if (result !== undefined) return result;
        } catch (error) {
            if (!(error instanceof Error && /^GitHub GET .+: HTTP 404$/.test(error.message))) throw error;
        }
    }
    throw new Error(failure);
}

export async function previewRef(api: GitHub, tag: string) {
    const refs = await api.request<Ref[]>(`git/matching-refs/tags/${tag}`);
    const exact = refs.filter(row => row.ref === `refs/tags/${tag}`);
    const [ref] = exact;
    if (!ref) return undefined;
    if (exact.length !== 1 || ref.object.type !== 'tag' || !commit.test(ref.object.sha)) return { number: 0 };
    const annotation = await api.request<{ sha: string; tag: string; message: string; object: Ref['object'] }>(
        `git/tags/${ref.object.sha}`
    );
    const number = Number(/^DSH preview PR #([1-9]\d*)(?:\r?\n)?$/.exec(annotation.message)?.[1]);
    if (
        !Number.isSafeInteger(number) ||
        annotation.sha !== ref.object.sha ||
        annotation.tag !== tag ||
        annotation.object.type !== 'commit' ||
        !commit.test(annotation.object.sha)
    )
        return { number: 0 };
    return { number, oid: ref.object.sha, head: annotation.object.sha };
}

function checkOwner(release: Release, tag: string, message: string) {
    if (!Number.isSafeInteger(release.id) || release.id < 1 || release.tag_name !== tag)
        throw new Error(`Не подтверждены идентификатор или тег выпуска ${tag}`);
    if (release.prerelease !== true || typeof release.draft !== 'boolean' || release.immutable)
        throw new Error(`Выпуск ${tag} не является изменяемым предварительным выпуском`);
    if (text(release.body)?.split('\n', 1)[0] !== `<!-- ${message} -->`)
        throw new Error(`Не подтверждена принадлежность описания выпуска ${tag}`);
}

function unchanged(previous: Release, current: Release) {
    const tag = previous.tag_name;
    if (previous.id !== current.id) throw new Error(`Изменился идентификатор выпуска ${tag}`);
    if (previous.draft !== current.draft) throw new Error(`Изменился статус черновика ${tag}`);
    if (previous.name !== current.name) throw new Error(`Изменилось название выпуска ${tag}`);
    if (text(previous.body) !== text(current.body)) throw new Error(`Изменилось описание выпуска ${tag}`);
}

async function owned(api: GitHub, number: number, tag: string) {
    const message = owner(number, tag);
    const ref = await previewRef(api, tag);
    const release = await api.release(tag);
    if (!ref) {
        if (release) throw new Error(`Нет тега ${tag} для выпуска ${release.id}. Требуется ручная проверка владельцем`);
        return undefined;
    }
    if (ref.number !== number || !ref.oid || !ref.head) throw new Error(`Не подтверждена принадлежность аннотированного тега ${tag}`);
    if (release) checkOwner(release, tag, message);
    return { oid: ref.oid, head: ref.head, release };
}

async function assetContent(api: GitHub, asset: Release['assets'][number]) {
    if (!archive.test(asset.name)) throw new Error('Обнаружено постороннее вложение в предварительном выпуске');
    if (emptyStarter(asset)) return Buffer.alloc(0);
    if (asset.state !== 'uploaded') throw new Error(`Не завершена загрузка ${asset.name}`);
    const bytes = await api.assetBytes(asset.id);
    if (!bytes.length || asset.size !== bytes.length) throw new Error(`Не подтверждён размер ${asset.name}`);
    if (
        asset.digest !== null &&
        asset.digest !== undefined &&
        asset.digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`
    )
        throw new Error(`Не подтверждено содержимое ${asset.name}`);
    return bytes;
}

export async function removePreview(
    api: GitHub,
    number: number,
    obsolete: () => Promise<boolean>,
    tag: string,
    expected?: { oid: string; id: number | undefined }
) {
    owner(number, tag);
    const changed = () => report(`Очистка \`${tag}\` остановлена: состояние запроса изменилось.`);
    try {
        if (!(await obsolete())) return changed();
        const initial = await owned(api, number, tag);
        if (!initial) return report(`Выпуск и тег \`${tag}\` отсутствуют. Удалять нечего.`);
        if (expected && (expected.oid !== initial.oid || expected.id !== initial.release?.id)) throw new Error(`Изменился владелец ${tag}`);
        const attachments = initial.release ? await withAssets(api, initial.release) : undefined;
        const contents = new Map<number, Buffer>();
        for (const asset of attachments?.assets ?? []) contents.set(asset.id, await assetContent(api, asset));
        const latest = await owned(api, number, tag);
        if (latest?.oid !== initial.oid || latest.release?.id !== initial.release?.id) throw new Error(`Изменился владелец ${tag}`);
        if (attachments && latest.release) {
            unchanged(attachments, latest.release);
            const checked = await withAssets(api, latest.release, attachments.assets);
            if (checked.assets.length !== contents.size) throw new Error(`Изменился состав выпуска ${tag}`);
            for (const asset of checked.assets) {
                if (!contents.get(asset.id)?.equals(await assetContent(api, asset))) throw new Error(`Изменилось содержимое ${tag}`);
            }
            if (!(await obsolete())) return changed();
            await api.request(`releases/${attachments.id}`, 'DELETE');
            report(
                `Удалён ${attachments.draft ? 'черновик' : 'предварительный выпуск'} \`${tag}\` в GitHub Releases. Вложений удалено вместе с ним: ${attachments.assets.length}.`
            );
            const current = await owned(api, number, tag);
            if (!current) return report(`Тег \`${tag}\` уже отсутствует.`);
            if (current.release || current.oid !== initial.oid) throw new Error(`После удаления выпуска изменился владелец ${tag}`);
        } else report(`Выпуск \`${tag}\` отсутствует. Остался только тег.`);
        if (!(await obsolete())) return changed();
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
        !version.endsWith(`-${tag}`) ||
        !stableVersion.test(version.slice(0, -tag.length - 1)) ||
        !notes.trim() ||
        !files.size ||
        [...files].some(([name, bytes]) => !archive.test(name) || !bytes.length)
    )
        throw new Error('Ожидались проверенный коммит, версия ветки, заметки и архивы');
    const body = checkBodyLength(`<!-- ${message} -->\n\n${notes}`);
    const annotate = async () => {
        await guard();
        const annotation = await api.request<{ sha: string }>('git/tags', 'POST', { tag, message, object: head, type: 'commit' });
        if (!commit.test(annotation.sha)) throw new Error(`Не подтверждено создание аннотации ${tag}`);
        return annotation.sha;
    };
    await guard();
    const previous = await owned(api, number, tag);
    const initialOid = previous?.oid ?? (await annotate());
    if (!previous) {
        await guard();
        await api.request('git/refs', 'POST', { ref: `refs/tags/${tag}`, sha: initialOid });
    }
    const target = await visible(() => owned(api, number, tag), `Не найден созданный тег ${tag}`);
    if (target.oid !== initialOid || target.head !== (previous?.head ?? head)) throw new Error(`Изменилась цель тега ${tag}`);
    if (target.release?.id !== previous?.release?.id) throw new Error(`Изменился идентификатор выпуска ${tag}`);
    if (previous?.release && target.release) unchanged(previous.release, target.release);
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
    checkOwner(release, tag, message);
    if (!target.release) unchanged({ ...release, draft: true, name: version, body }, release);

    // В списке выпусков новый черновик может появиться позднее, чем в ответе по идентификатору.
    let oid = target.oid;
    const current = async (expected: Release, publishing = false) => {
        const ref = await visible(async () => {
            const read = await previewRef(api, tag);
            return oid !== target.oid && read?.oid === target.oid ? undefined : read;
        }, `Не подтверждено обновление ссылки тега ${tag}`);
        if (ref?.number !== number || ref.oid !== oid || ref.head !== (oid === target.oid ? target.head : head))
            throw new Error(`Изменился владелец или коммит тега ${tag}`);
        const listed = await api.release(tag);
        if (listed && listed.id !== release.id) throw new Error(`Подменён выпуск ${tag} при проверке списка`);
        if (listed) {
            checkOwner(listed, tag, message);
            // После собственного PATCH список может ещё показывать ровно прежнюю версию.
            const lagging =
                publishing && listed.draft === release.draft && listed.name === release.name && text(listed.body) === text(release.body);
            if (!lagging) unchanged(expected, listed);
        }
        return visible(
            async () => {
                const live = await api.request<Release>(`releases/${release.id}`);
                checkOwner(live, tag, message);
                if (
                    publishing &&
                    live.id === release.id &&
                    live.draft === release.draft &&
                    live.name === release.name &&
                    text(live.body) === text(release.body)
                )
                    return undefined;
                unchanged(expected, live);
                return live;
            },
            `Не виден ${expected.draft ? 'черновик' : 'опубликованный выпуск'} ${release.id} для ${tag}`
        );
    };
    const before = await withAssets(api, await current(release));
    if (before.assets.some(asset => !files.has(asset.name))) throw new Error(`Посторонний файл в выпуске ${tag}`);
    let uploaded = 0;
    let assets = before.assets;
    const snapshot = async () => {
        const live = await withAssets(api, await current(release), assets);
        if (live.assets.length !== assets.length) throw new Error(`Изменился состав вложений ${tag}`);
        return live;
    };
    for (const [name, bytes] of files) {
        const asset = assets.find(item => item.name === name);
        if (asset) {
            const old = await assetContent(api, asset);
            if (old.equals(bytes)) continue;
            await snapshot();
            if (!old.equals(await assetContent(api, asset))) throw new Error(`Перед заменой изменилось содержимое ${name}`);
            await guard();
            await api.request(`releases/assets/${asset.id}`, 'DELETE');
            assets = assets.filter(item => item.id !== asset.id);
        }
        await snapshot();
        await guard();
        const created = await api.request<Release['assets'][number]>(
            `releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
            'POST',
            bytes
        );
        if (
            created.name !== name ||
            created.state !== 'uploaded' ||
            created.size !== bytes.length ||
            !Number.isSafeInteger(created.id) ||
            created.id < 1
        )
            throw new Error(`Не подтверждена загрузка ${name} в выпуск ${tag}`);
        await visible(async () => {
            const list = await api.list<Release['assets'][number]>(`releases/${release.id}/assets`);
            const found = list.find(item => item.id === created.id || item.name === name);
            if (found && (found.id !== created.id || found.name !== name)) throw new Error(`Подменено вложение ${name}`);
            return found;
        }, `Не видно загруженное вложение ${name} в выпуске ${tag}`);
        assets = [...assets, created];
        uploaded++;
    }
    const ready = await snapshot();
    if (!(await sameAssets(api, ready, files))) throw new Error(`Не подтверждены архивы ${tag} после загрузки`);
    if (target.head !== head) {
        const sha = await annotate();
        if (sha === oid) throw new Error(`Не обновлена аннотация ${tag}`);
        await snapshot();
        await guard();
        await api.request(`git/refs/tags/${tag}`, 'PATCH', { sha, force: true });
        oid = sha;
    }
    const updated = await snapshot();
    const edit = updated.draft || updated.name !== version || text(updated.body) !== text(body);
    const publishedState = { ...updated, name: version, body, draft: false };
    if (edit) {
        await guard();
        await api.request(`releases/${release.id}`, 'PATCH', { name: version, body, draft: false, prerelease: true, make_latest: 'false' });
    }
    const published = await withAssets(api, await current(publishedState, edit), assets);
    if (!(await sameAssets(api, published, files))) throw new Error(`Не подтверждены архивы ${tag} после публикации`);
    const links: string[] = [];
    for (const asset of published.assets) {
        const bytes = files.get(asset.name);
        if (!bytes || !(await api.assetMatches(asset.id, bytes))) throw new Error(`Не подтверждена загрузка ${asset.name}`);
        links.push(await api.verifyDownload(tag, asset.name, bytes));
    }
    const confirm = async () => {
        const live = await withAssets(api, await current(publishedState), published.assets);
        if (live.assets.length !== files.size) throw new Error(`После проверки ссылок изменился состав ${tag}`);
        await guard();
    };
    await confirm();
    const result =
        !target.release || target.release.draft ? 'опубликован' : edit || uploaded || target.head !== head ? 'обновлён' : 'уже актуален';
    report(
        `Предварительный выпуск \`${version}\` ${result} в GitHub Releases. Тег \`${tag}\` указывает на коммит \`${head.slice(0, 12)}\`.`
    );
    report(`Архивы \`.tgz\` - загружено в этом запуске: ${uploaded}, проверено по публичным ссылкам: ${links.length}.`);
    for (const link of links) report(link);
    return confirm;
}
