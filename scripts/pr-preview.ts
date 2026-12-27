import { join } from 'node:path';
import { type Context, context, planPreview, readChecked } from './pr-context.ts';
import { putPreview } from './preview-state.ts';
import { checkedSourceArchives } from './release-archives.ts';
import { report } from './release-summary.ts';
import { latestStable, previewTag } from './release-version.ts';
import { verifyTarget } from './stable-tag.ts';

export async function publish(ctx: Context) {
    const { api, env, expected, cwd } = ctx;
    if (!env.RUNNER_TEMP) throw new Error('Нет каталога предварительных архивов');
    report('Сверяем сборку, версию и заметки проверяемого коммита перед публикацией в GitHub Releases.');
    const { version, stable, stableSha, notes, merge } = await planPreview(ctx, 'publish');
    if (version !== env.VERSION || stable !== env.STABLE) throw new Error('Изменилась версия выпуска или стабильная граница');
    const files = await checkedSourceArchives(join(env.RUNNER_TEMP, 'archives'), version, expected.head, cwd);
    report(
        `Заметки и архивы проверены. Версия: \`${version}\`. Архивов: ${files.size}. После публикации проверим каждую ссылку на скачивание.`
    );
    const guard = async () => {
        if ((await latestStable(api)) !== stable || !(await verifyTarget(api, stable, stableSha)))
            throw new Error('Изменился последний стабильный выпуск или его тег');
        const pr = await readChecked(ctx, true);
        if (pr.merge_commit_sha !== merge || pr.mergeable !== true) throw new Error('Изменилось пробное слияние. Повторите все задания');
    };
    await putPreview(api, expected.number, expected.head, version, notes, files, guard, previewTag(expected.ref));
}

if (import.meta.main) {
    try {
        await publish(context(process.env));
    } catch (error) {
        report('Предварительная публикация не подтверждена. Проверьте журнал шага перед повтором всех заданий.');
        throw error;
    }
}
