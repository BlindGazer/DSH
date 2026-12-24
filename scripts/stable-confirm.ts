import type { GitHub } from './github-release.ts';
import { checkStableRelease, emptyStarter, withAssets } from './stable-draft.ts';
import { checkPlan, type StablePlan } from './stable-release.ts';
import { releaseProofFromHashes, tagObject, verifyTag } from './stable-tag.ts';

export async function confirmStable(
    api: GitHub,
    plan: StablePlan,
    assets: Record<string, string>,
    cwd = process.cwd()
): Promise<number | undefined> {
    if (plan.repository !== api.repository || !Number.isSafeInteger(plan.number) || plan.number < 1)
        throw new Error('Не подтверждены репозиторий и номер PR');
    const { names, notes } = checkPlan(plan, cwd);
    const remaining = new Map(Object.entries(assets));
    if (!names.length || names.length !== remaining.size || names.some(name => !remaining.has(`${name}.tgz`)))
        throw new Error(`Неверный список архивов в журнале ${plan.version}`);
    for (const [name, hash] of remaining) {
        if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw new Error(`Неверный SHA-256 в журнале: ${name}`);
    }

    const proof = releaseProofFromHashes(plan, assets);
    const oid = tagObject(plan, proof, cwd);
    const tagged = await verifyTag(api, plan, proof, cwd, oid);
    const release = await api.release(plan.version);
    if (!release) return;
    if (!tagged) throw new Error(`Выпуск ${plan.version} уже есть, но тег отсутствует`);
    checkStableRelease(release, plan.version, notes);

    const { assets: listed } = await withAssets(api, release);
    if (listed.filter(emptyStarter).length > 1) throw new Error('Несколько незавершённых загрузок в одном черновике');
    for (const asset of listed) {
        const hash = remaining.get(asset.name);
        if (hash && release.draft && emptyStarter(asset)) continue;
        if (!hash || asset.state !== 'uploaded') throw new Error(`Неожиданный или незагруженный архив ${plan.version}: ${asset.name}`);
        remaining.delete(asset.name);
        const digest = asset.digest ?? `sha256:${await api.assetHash(asset.id)}`;
        if (digest !== `sha256:${hash}`) throw new Error(`Не совпадает SHA-256 ${plan.version}: ${asset.name}`);
    }
    if (!release.draft && remaining.size) throw new Error(`Неполный выпуск ${plan.version}: нет ${[...remaining.keys()].join(', ')}`);
    // Загрузка для проверки SHA-256 может занять время. Не подтверждаем выпуск, если за это время тег изменился.
    if (!(await verifyTag(api, plan, proof, cwd, oid))) throw new Error(`Исчез тег ${plan.version}`);
    return release.draft ? undefined : release.id;
}
