import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GitHub } from './github-release.ts';
import { latestStable } from './release-version.ts';
import { publishDraft } from './stable-draft.ts';
import { checkMain, closedEvent, planStable, type StablePlan } from './stable-release.ts';
import { verifyTarget } from './stable-tag.ts';

export async function publishStable(api: GitHub, plan: StablePlan, dir: string, cwd = process.cwd()) {
    // Планирование и короткий путь обходятся без установки зависимостей.
    const { checkedSourceArchives } = await import('./release-archives.ts');
    const { confirmStable } = await import('./stable-confirm.ts');
    const { cleanup } = await import('./pr-cleanup.ts');
    const { version, after, notes } = plan;
    if (plan.published) {
        if (!plan.id) throw new Error('Не определён опубликованный выпуск');
        await confirmStable(api, plan, plan.id, undefined, cwd);
    } else {
        const files = await checkedSourceArchives(dir, version, after, cwd);
        const release = await publishDraft(api, version, after, notes, files, async stage => {
            if ((await latestStable(api)) !== plan.latest) throw new Error('Изменился предыдущий стабильный выпуск');
            const tagged = await verifyTarget(api, version, after);
            await checkMain(api, plan.tools);
            if (stage === 'create' && (tagged || plan.id)) throw new Error(`Занят тег или исчез черновик ${version}`);
            // Сначала сохраняем проверенный черновик с точной целью. Ссылка создаётся один раз, без PATCH и force.
            if (stage === 'publish' && !tagged) {
                await api.request('git/refs', 'POST', { ref: `refs/tags/${version}`, sha: after });
                if (!(await verifyTarget(api, version, after))) throw new Error(`Не подтверждён тег ${version}`);
                await checkMain(api, plan.tools);
            }
        });
        await confirmStable(api, plan, release.id, files, cwd);
    }
    await cleanup(api, plan.number, after);
}

async function main() {
    const { GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GH_TOKEN, GITHUB_OUTPUT, TOOLS, VERSION, PUBLISHED, RUNNER_TEMP } =
        process.env;
    if (!GITHUB_REPOSITORY || !GH_TOKEN || !GITHUB_EVENT_PATH || GITHUB_EVENT_NAME !== 'pull_request_target' || !GITHUB_OUTPUT)
        throw new Error('Ожидается доверенное событие завершения PR');
    const event = closedEvent(GITHUB_REPOSITORY, JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')));
    if (!event) throw new Error('Нет слияния с main');
    const api = new GitHub(GITHUB_REPOSITORY, GH_TOKEN);
    const tools = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const plan = await planStable(api, event, tools, process.cwd(), process.argv[2] === 'plan' ? 'plan' : 'publish');
    if (process.argv[2] === 'plan') {
        if (plan)
            appendFileSync(GITHUB_OUTPUT, `tools=${tools}\nsha=${plan.after}\nversion=${plan.version}\npublished=${plan.published}\n`);
        return;
    }
    if (
        process.argv[2] !== 'publish' ||
        !RUNNER_TEMP ||
        !plan ||
        tools !== TOOLS ||
        plan.version !== VERSION ||
        (PUBLISHED === 'true' && !plan.published)
    )
        throw new Error('Состояние выпуска изменилось. Повторите все задания');
    await publishStable(api, plan, join(RUNNER_TEMP, 'stable-archives'));
}

if (import.meta.main) await main();
