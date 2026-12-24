import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkWorkflowAccess, GitHub } from './github-release.ts';
import { releaseType } from './release-version.ts';
import {
    checkPlan,
    closedEvent,
    confirmedUpdate,
    latestStable,
    type MergeEvent,
    mainHistory,
    preparePlan,
    type StablePlan
} from './stable-release.ts';
import { ensureStableTag, sendTag } from './stable-tag.ts';

export async function publishStable(
    api: GitHub,
    plan: StablePlan,
    dir: string,
    create: (oid: string, version: string) => void,
    cwd = process.cwd()
) {
    // В read-only задании планирования нет внешних зависимостей. Загрузить их только в издателе.
    const { checkedArchives } = await import('./release-archives.ts');
    const { publishDraft } = await import('./stable-draft.ts');
    const { names, notes } = checkPlan(plan, cwd);
    const files = await checkedArchives(dir, plan.version, names);
    const checkPrevious = async () => {
        const ref = await api.request<{ ref: string; object: { type: string; sha: string } }>('git/ref/heads/main');
        if (ref.ref !== 'refs/heads/main' || ref.object.type !== 'commit') throw new Error('Не подтверждена основная ветка main');
        checkWorkflowAccess(ref.object.sha, plan.snapshot, cwd);
        if ((await latestStable(api)) !== plan.previous) throw new Error('Изменился предыдущий стабильный выпуск');
    };
    const guard = await ensureStableTag(api, plan, files, create, checkPrevious, cwd);
    await publishDraft(api, plan.version, plan.snapshot, notes, files, async stage => {
        await guard();
        if (stage === 'create' || stage === 'publish') await checkPrevious();
    });
    await guard();
    if ((await latestStable(api)) !== plan.version) throw new Error('GitHub не подтвердил последний стабильный выпуск');
}

export async function planEvent(api: GitHub, event: MergeEvent, start: string, previous?: string, cwd = process.cwd()) {
    const rows = await mainHistory(api, start);
    const update = await confirmedUpdate(api, event, rows);
    if (!update) {
        console.log(`PR #${event.number} не является прямым владельцем обновления main`);
        return;
    }
    if (releaseType(event.labels) === 'skip') return;
    return preparePlan(event, update.before, previous ?? (await latestStable(api)), cwd);
}

async function main() {
    const {
        GITHUB_REPOSITORY: repository,
        GITHUB_EVENT_NAME,
        GITHUB_EVENT_PATH,
        GH_TOKEN: token,
        GITHUB_OUTPUT,
        DSH_RELEASE_BASE_SHA: start,
        PREVIOUS,
        VERSION,
        SNAPSHOT,
        RUNNER_TEMP
    } = process.env;
    if (!repository || !token || !GITHUB_EVENT_PATH || GITHUB_EVENT_NAME !== 'pull_request_target' || !GITHUB_OUTPUT)
        throw new Error('Ожидается доверенное событие завершения PR');
    const event = closedEvent(repository, JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')));
    if (!event) return;
    if (!start) throw new Error('Сначала проверьте историю main в согласованной среде и задайте DSH_RELEASE_BASE_SHA');
    const api = new GitHub(repository, token);
    const mode = process.argv[2];
    const plan = await planEvent(api, event, start, mode === 'publish' ? PREVIOUS : undefined);
    if (mode === 'plan') {
        if (plan)
            appendFileSync(
                GITHUB_OUTPUT,
                `sha=${plan.after}\nversion=${plan.version}\nprevious=${plan.previous}\nsnapshot=${plan.snapshot}\n`
            );
        return;
    }
    if (!plan || mode !== 'publish' || !RUNNER_TEMP || plan.version !== VERSION || plan.snapshot !== SNAPSHOT || plan.previous !== PREVIOUS)
        throw new Error('Выпуск не соответствует плану сборки');
    await publishStable(api, plan, join(RUNNER_TEMP, 'stable-archives'), (oid, version) => sendTag(repository, token, oid, version));
}

if (import.meta.main) await main();
