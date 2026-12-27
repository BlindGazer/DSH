import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GitHub } from './github-release.ts';
import { report } from './release-summary.ts';
import { latestStable, releaseType } from './release-version.ts';
import { publishDraft } from './stable-draft.ts';
import { checkMain, closedEvent, type MergeEvent, planStable, type StablePlan } from './stable-release.ts';
import { verifyTarget } from './stable-tag.ts';

const purpose = {
    plan: 'Проверяем, какой PR вошёл в main, что изменилось и нужен ли новый выпуск.',
    publish: 'Сверяем сборку с результатом слияния, публикуем архивы .tgz в GitHub Releases и проверяем ссылки для скачивания.',
    cleanup: 'Повторно проверяем стабильный выпуск и все его архивы перед удалением предварительной версии этого PR.'
};

async function publishStable(api: GitHub, plan: StablePlan, dir: string, cwd: string) {
    // Планирование и короткий путь обходятся без установки зависимостей.
    const { checkedSourceArchives } = await import('./release-archives.ts');
    const { confirmStable } = await import('./stable-confirm.ts');
    const { version, after, notes } = plan;
    if (plan.published) {
        if (!plan.id) throw new Error('Не определён опубликованный выпуск');
        const count = await confirmStable(api, plan, plan.id, undefined, cwd);
        report(`Версия \`${version}\` уже опубликована. Проверено архивов: ${count}. Повторная публикация не нужна.`);
        return plan.id;
    }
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
    const count = await confirmStable(api, plan, release.id, files, cwd);
    report(
        `Опубликована версия \`${version}\` для PR #${plan.number}. Тег указывает на \`${after.slice(0, 12)}\`. Архивов по проверенным ссылкам: ${count}.`
    );
    return release.id;
}

export async function runStable(api: GitHub, event: MergeEvent, stage: keyof typeof purpose, env: NodeJS.ProcessEnv, cwd = process.cwd()) {
    report(purpose[stage]);
    const { GITHUB_OUTPUT, TOOLS, MERGE_SHA, VERSION, RELEASE_ID, RUNNER_TEMP } = env;
    const tools = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const plan = await planStable(api, event, tools, cwd, stage === 'plan' ? 'plan' : 'publish');
    if (stage === 'plan') {
        if (!plan) return;
        if (!GITHUB_OUTPUT) throw new Error('Нет выходных данных расчёта');
        appendFileSync(
            GITHUB_OUTPUT,
            `tools=${tools}\nsha=${plan.after}\nversion=${plan.version}\npublished=${plan.published}\nrelease_id=${plan.id ?? ''}\n`
        );
        report(
            plan.published
                ? `Версия \`${plan.version}\` для PR #${plan.number} уже опубликована. Вместо сборки и публикации нужна только проверка перед очисткой.`
                : `PR #${plan.number}: после \`${plan.latest}\` выбрана версия \`${plan.version}\` (${releaseType(plan.labels)}). ` +
                      'Номер применяется только при упаковке. Тесты и проверка пакетов ждут успешной сборки. При сбое обязательной проверки публикация и очистка не запускаются.'
        );
        return;
    }
    if (!plan || tools !== TOOLS || plan.version !== VERSION || plan.after !== MERGE_SHA || (RELEASE_ID && String(plan.id) !== RELEASE_ID))
        throw new Error('Состояние выпуска изменилось. Повторите все задания');
    if (stage === 'publish') {
        if (!RUNNER_TEMP || !GITHUB_OUTPUT) throw new Error('Нет каталога сборки или выходных данных публикации');
        const id = await publishStable(api, plan, join(RUNNER_TEMP, 'stable-archives'), cwd);
        appendFileSync(GITHUB_OUTPUT, `release_id=${id}\n`);
        return;
    }
    if (!plan.published || !plan.id || !RELEASE_ID) throw new Error('Не подтверждён выпуск для очистки');
    const { confirmStable } = await import('./stable-confirm.ts');
    const { cleanup } = await import('./pr-cleanup.ts');
    const count = await confirmStable(api, plan, plan.id, undefined, cwd);
    report(`Для PR #${plan.number} подтверждены тег \`${plan.version}\`, описание и доступность всех архивов (${count}).`);
    await cleanup(api, plan.number, plan.after);
}

if (import.meta.main) {
    const { GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GH_TOKEN } = process.env;
    const stage = process.argv[2];
    if (
        !GITHUB_REPOSITORY ||
        !GH_TOKEN ||
        !GITHUB_EVENT_PATH ||
        GITHUB_EVENT_NAME !== 'pull_request_target' ||
        (stage !== 'plan' && stage !== 'publish' && stage !== 'cleanup')
    )
        throw new Error('Ожидается доверенное событие завершения PR');
    const event = closedEvent(GITHUB_REPOSITORY, JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')));
    if (!event) throw new Error('Нет слияния с main');
    try {
        await runStable(new GitHub(GITHUB_REPOSITORY, GH_TOKEN), event, stage, process.env);
    } catch (error) {
        report('Задание остановлено. Причина указана в журнале этого шага.');
        throw error;
    }
}
