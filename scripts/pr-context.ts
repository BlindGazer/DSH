import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { checkWorkflowAccess, GitHub } from './github-release.ts';
import { selectChanges } from './pr-changes.ts';
import { type Attempt, cancelOlder, commit, currentPull, type Pull, positive, StaleAttempt } from './preview-run.ts';
import { sourceVersion } from './release-manifests.ts';
import { currentNotes, MergeParentsChanged, releaseNotes } from './release-notes.ts';
import { report, runStep } from './release-summary.ts';
import { canPublish, checkReleaseVersion, previewVersion, releaseType } from './release-version.ts';
import { stableCatalog, verifyTarget } from './stable-tag.ts';

interface Event {
    action: string;
    repository: { full_name: string; default_branch: string };
    number: number;
    pull_request: Pull;
}

export interface Context {
    api: GitHub;
    expected: Attempt;
    cwd: string;
    env: NodeJS.ProcessEnv;
}

export function context(env: NodeJS.ProcessEnv, cwd = process.cwd()): Context {
    const { GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: repository, GH_TOKEN: token, GITHUB_SHA: tools } = env;
    if (!file || !repository || !token || !tools || env.GITHUB_EVENT_NAME !== 'pull_request_target')
        throw new Error('Нужно доверенное событие проверки изменений');
    const { action, number, pull_request: pr, repository: origin }: Event = JSON.parse(readFileSync(file, 'utf8'));
    const id = Number(env.GITHUB_RUN_ID);
    const attempt = Number(env.GITHUB_RUN_ATTEMPT);
    const source = pr.head.repo?.full_name;
    if (
        !['opened', 'reopened', 'synchronize'].includes(action) ||
        !positive(id) ||
        !positive(attempt) ||
        !positive(number) ||
        number !== pr.number ||
        pr.state !== 'open' ||
        origin.full_name !== repository ||
        origin.default_branch !== 'main' ||
        pr.base.repo.full_name !== repository ||
        pr.base.ref !== 'main' ||
        !source ||
        !pr.head.ref ||
        !commit.test(pr.head.sha) ||
        !commit.test(tools) ||
        pr.base.sha !== tools ||
        execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim() !== tools
    )
        throw new Error('Не подтверждены событие, запрос или ревизия инструментов main');
    return {
        api: new GitHub(repository, token),
        expected: { id, attempt, number, tools, source, head: pr.head.sha, ref: pr.head.ref },
        env,
        cwd
    };
}

// Публичные ссылки базы, а не URL автора. Git читает объекты, не меняя дерево доверенных инструментов.
function fetchRef({ cwd, expected }: Context, name: 'head' | 'merge') {
    const ref = `refs/pull/${expected.number}/${name}`;
    const result = spawnSync('git', ['--no-replace-objects', 'fetch', '--no-tags', '--no-recurse-submodules', 'origin', ref], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' }
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        if (name === 'merge' && result.stderr.includes(`couldn't find remote ref ${ref}`)) return undefined;
        throw new Error(`Не удалось получить ${ref} (git fetch: ${result.status})`);
    }
    return execFileSync('git', ['--no-replace-objects', 'rev-parse', '--verify', 'FETCH_HEAD^{commit}'], { cwd, encoding: 'utf8' }).trim();
}

function decision(ctx: Context, pr: Pull, project: boolean) {
    const { head, tools, attempt, source, ref } = ctx.expected;
    const internal = source === ctx.api.repository;
    const skip = releaseType(pr.labels) === 'skip';
    return { head, tools, attempt, project, internal, skip, publish: canPublish(ref, internal, project, pr.labels) };
}

export async function readChecked(ctx: Context, project: boolean, stage: 'description' | 'version' | 'publish' | 'cleanup') {
    const { pr } = await currentPull(ctx.api, ctx.expected, stage);
    const data = decision(ctx, pr, project);
    const { HEAD_SHA, TOOLS, ATTEMPT, PROJECT, INTERNAL, SKIP, PUBLISH } = ctx.env;
    if (
        HEAD_SHA !== data.head ||
        TOOLS !== data.tools ||
        ATTEMPT !== String(data.attempt) ||
        PROJECT !== String(project) ||
        INTERNAL !== String(data.internal) ||
        SKIP !== String(data.skip) ||
        PUBLISH !== String(data.publish)
    )
        throw new Error('Изменились проверяемый коммит, метка release:skip, состав или попытка. Повторите все задания');
    return pr;
}

export function changes(ctx: Context) {
    const { tools, head } = ctx.expected;
    if (fetchRef(ctx, 'head') !== head) throw new StaleAttempt('Исходная ветка изменилась при получении истории');
    const selected = selectChanges(tools, head, ctx.cwd);
    if (selected.project && selected.tooling) throw new Error('Средства выпуска требуют отдельного запроса без изменений проекта');
    return selected;
}

export async function mergedNotes(ctx: Context, read: () => Promise<Pull>, previous?: string) {
    const { tools, head } = ctx.expected;
    for (let i = 0; i < 3; i++) {
        if (i) await delay(1000);
        const pr = await read();
        if (pr.mergeable === false) throw new Error('Разрешите конфликт слияния перед проверкой заметок');
        if (pr.mergeable !== true || !pr.merge_commit_sha) continue;
        const merge = fetchRef(ctx, 'merge');
        if (!merge || merge !== pr.merge_commit_sha) continue;
        try {
            const notes = currentNotes(tools, merge, { cwd: ctx.cwd, head, skip: previous === undefined, previous });
            return { pr, merge, notes };
        } catch (error) {
            if (!(error instanceof MergeParentsChanged)) throw error;
        }
    }
    throw new Error('Не удалось подтвердить пробное слияние и его родителей. Повторите проверку');
}

function output(ctx: Context, data: Record<string, string | number | boolean>) {
    const path = ctx.env.GITHUB_OUTPUT;
    if (!path) throw new Error('Нет файла результатов задания');
    appendFileSync(
        path,
        Object.entries(data)
            .map(([key, value]) => `${key}=${value}\n`)
            .join('')
    );
}

export async function metadata(ctx: Context) {
    report('Проверяем актуальность запроса, состав изменений от общей базы, метку и новые заметки.');
    const { api, expected } = ctx;
    try {
        await cancelOlder(api, expected);
        const { project, reason } = changes(ctx);
        const { pr, merge, notes } = await mergedNotes(ctx, async () => (await currentPull(api, expected)).pr);
        if (notes) {
            // Проверка размера нужна и без публикации. Каталог не заменяет подтверждение архивов при расчёте версии.
            const { current } = await stableCatalog(api, expected.tools, ctx.cwd);
            if (!(await verifyTarget(api, current.version, current.sha)))
                throw new Error('Не подтверждён тег для проверки размера заметок');
            releaseNotes(current.sha, merge, { cwd: ctx.cwd });
        }
        const data = decision(ctx, pr, project);
        if (project) sourceVersion(expected.head, ctx.cwd);
        output(ctx, { ...data, current: true });
        report(reason);
        if (!data.internal) report('Сторонняя копия: обновление описания, упаковка, публикация и очистка пропущены.');
        else if (data.skip) report('Метка `release:skip` отключает расчёт версии, упаковку и публикацию, но не проверки.');
        else if (!data.publish) report('Для этой ветки или состава изменений расчёт версии, упаковка и публикация не нужны.');
        else report('Предварительный выпуск разрешён только после расчёта версии и всех обязательных проверок.');
    } catch (error) {
        if (!(error instanceof StaleAttempt)) throw error;
        output(ctx, { current: false });
        report(`Проверка устарела: ${error.message}. Дальнейшие задания пропущены.`);
    }
}

export async function planPreview(ctx: Context, stage: 'version' | 'publish' = 'version') {
    const { api, expected, cwd } = ctx;
    const { head, tools, ref } = expected;
    const { project } = changes(ctx);
    const live = await readChecked(ctx, project, stage);
    if (!decision(ctx, live, project).publish) throw new Error('Предварительный выпуск не разрешён');
    checkWorkflowAccess(tools, head, cwd);
    const { confirmedStable } = await import('./stable-release.ts');
    const stable = await confirmedStable(api, tools, cwd);
    const { pr, merge, notes } = await mergedNotes(ctx, () => readChecked(ctx, project, stage), stable.sha);
    const source = sourceVersion(head, cwd);
    if (sourceVersion(merge, cwd) !== source) throw new Error('Версия ветки не совпадает с результатом пробного слияния');
    const version = previewVersion(source, pr.labels, ref);
    if ((stage === 'version' || source !== stable.version) && !checkReleaseVersion(source, stable.version))
        report('Версия не изменилась. Предварительный выпуск разрешён, стабильного выпуска после слияния не будет.');
    return { stable: stable.version, stableSha: stable.sha, version, notes: notes || `Версия / Version: ${version}`, merge };
}

export async function cleanup(ctx: Context) {
    if (ctx.expected.source !== ctx.api.repository) throw new Error('Сторонняя копия не может выполнять очистку');
    const { project } = changes(ctx);
    const guard = async () => {
        await readChecked(ctx, project, 'cleanup');
    };
    const { sweep } = await import('./pr-cleanup.ts');
    await sweep(ctx.api, guard);
}

async function main() {
    const ctx = context(process.env);
    const stage = process.argv[2];
    if (stage === 'metadata') await metadata(ctx);
    else if (stage === 'version') {
        report('Сверяем версии манифестов и заметки со стабильным выпуском, не меняя исходники.');
        const { version, stable } = await planPreview(ctx);
        output(ctx, { version, stable });
        report(`Предварительная версия: \`${version}\`. Последняя стабильная версия: \`${stable}\`.`);
    } else if (stage === 'cleanup') await cleanup(ctx);
    else throw new Error('Неизвестный этап предварительного выпуска');
}

if (import.meta.main)
    await runStep(
        main,
        process.argv[2] === 'cleanup' ? 'Отложенная очистка не завершена.' : 'Проверка не пройдена. Упаковка и публикация пропущены.'
    );
