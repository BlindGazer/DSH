import { createHash } from 'node:crypto';
import type { GitHub, Release } from './github-release.ts';
import { checkedSourceArchives } from './release-archives.ts';
import { withAssets } from './stable-draft.ts';
import { checkMain, type StablePlan } from './stable-release.ts';

type Confirmation = Pick<StablePlan, 'version' | 'after' | 'tools'>;

// Тег и ID уже сверены при выборе выпуска. Копия из API нужна только без контрольной суммы.
export async function confirmStable(api: GitHub, plan: Confirmation, release: Release, cwd = process.cwd()) {
    const { version, after } = plan;
    const { assets, published_at } = await withAssets(api, release);
    const published = Date.parse(published_at ?? '');
    const downloaded = new Map<string, Buffer>();
    for (const asset of assets) {
        if (asset.state !== 'uploaded') throw new Error(`Не завершена загрузка ${asset.name}`);
        if (!(Date.parse(asset.created_at ?? '') <= published)) throw new Error(`Не подтверждено время загрузки ${asset.name}`);
        const bytes = await api.publicAssetBytes(version, asset.name);
        if (asset.digest === null || asset.digest === undefined) {
            if (!bytes.equals(await api.assetBytes(asset.id))) throw new Error(`Публичный архив ${asset.name} отличается от копии из API`);
        } else if (asset.digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`) {
            throw new Error(`Не подтверждён SHA-256 ${asset.name}`);
        }
        downloaded.set(asset.name, bytes);
    }
    await checkedSourceArchives(downloaded, version, after, cwd);
    await checkMain(api, plan.tools);
    return downloaded.size;
}
