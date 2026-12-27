import type { GitHub } from './github-release.ts';
import { removePreview } from './preview-state.ts';

// Текущая ветка не доказывает владение другими тегами. Переходим только с точного pr-<номер> этого PR.
export async function retireLegacy(api: GitHub, number: number, confirmPublished: () => Promise<void>) {
    await removePreview(
        api,
        number,
        async () => {
            await confirmPublished();
            return true;
        },
        `pr-${number}`
    );
}
