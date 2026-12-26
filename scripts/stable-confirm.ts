import { createHash } from 'node:crypto';
import type { GitHub } from './github-release.ts';
import { checkedSourceArchives } from './release-archives.ts';
import { latestStable } from './release-version.ts';
import { checkStableRelease, withAssets } from './stable-draft.ts';
import { checkMain, type StablePlan } from './stable-release.ts';
import { verifyTarget } from './stable-tag.ts';

export async function confirmStable(api: GitHub, plan: StablePlan, id: number, files?: ReadonlyMap<string, Buffer>, cwd = process.cwd()) {
    const { version, after, notes } = plan;
    const read = async () => {
        const current = await api.release(version);
        if (!current || !(await verifyTarget(api, version, after))) throw new Error(`Нет выпуска или тега ${version}`);
        checkStableRelease(current, version, notes, false, id);
        return current;
    };
    const { assets } = await withAssets(api, await read());
    const downloaded = new Map<string, Buffer>();
    for (const asset of assets) {
        if (asset.state !== 'uploaded') throw new Error(`Не завершена загрузка ${asset.name}`);
        const bytes = await api.assetBytes(asset.id);
        if (files && !files.get(asset.name)?.equals(bytes)) throw new Error(`Изменился архив ${asset.name}`);
        if (
            asset.digest !== null &&
            asset.digest !== undefined &&
            asset.digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`
        )
            throw new Error(`Не подтверждён SHA-256 ${asset.name}`);
        downloaded.set(asset.name, bytes);
    }
    await checkedSourceArchives(downloaded, version, after, cwd);
    // Проверка всех загрузок не мгновенна. Нельзя удалять предварительный выпуск по устаревшим данным.
    const fresh = await withAssets(api, await read(), assets);
    if (assets.length !== fresh.assets.length || (await latestStable(api)) !== (plan.published ? plan.latest : version))
        throw new Error('Изменились архивы или последний стабильный выпуск');
    await checkMain(api, plan.tools);
}
