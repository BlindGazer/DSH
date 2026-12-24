import { readFileSync } from 'node:fs';
import { GitHub } from './github-release.ts';
import type { Pull } from './pr-description.ts';
import { removePreview } from './preview-state.ts';
import { cleanupPreview } from './release-tags.ts';

export async function cleanup(api: GitHub, number: number) {
    const obsolete = async () => {
        const pr = await api.request<Pull>(`pulls/${number}`);
        return (
            pr.number === number &&
            pr.head.repo?.full_name === api.repository &&
            pr.base.repo.full_name === api.repository &&
            (pr.state === 'closed' || (pr.state === 'open' && !!pr.base.ref && pr.base.ref !== 'main'))
        );
    };
    await removePreview(api, number, obsolete);
    if (await obsolete()) cleanupPreview(String(number), api.repository);
}

if (import.meta.main) {
    const { GITHUB_EVENT_PATH, GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
    if (!GITHUB_EVENT_PATH || GITHUB_EVENT_NAME !== 'pull_request_target' || !GITHUB_REPOSITORY || !GH_TOKEN)
        throw new Error('Нет события очистки PR');
    const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
    if (
        event.pull_request.head.repo?.full_name === GITHUB_REPOSITORY &&
        (event.action === 'closed' || (event.action === 'edited' && event.changes?.base?.ref?.from === 'main'))
    ) {
        await cleanup(new GitHub(GITHUB_REPOSITORY, GH_TOKEN), event.number);
    }
}
