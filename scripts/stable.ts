import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkWorkflowAccess, GitHub } from './github-release.ts';
import { type Activity, directOwner } from './release-history.ts';
import { ReleaseLedger } from './release-ledger.ts';
import { completeRelease, type Ledger, register, saveAssets, selectRelease } from './release-queue.ts';
import { recoveryEvent } from './release-recovery.ts';
import { confirmStable } from './stable-confirm.ts';
import { checkPlan, closedEvent, latestStable, type MergeEvent, mainHistory, preparePlan, type StablePlan } from './stable-release.ts';
import { archiveHashes, ensureStableTag, sendTag, stableTag } from './stable-tag.ts';

export async function publishStable(
    api: GitHub,
    plan: StablePlan,
    dir: string,
    create: (oid: string, version: string) => void,
    ledger: Ledger,
    cwd = process.cwd()
) {
    // Регистрации и обходу журнала не нужны внешние зависимости проверки архивов.
    const { checkedArchives } = await import('./release-archives.ts');
    const { publishDraft } = await import('./stable-draft.ts');
    const { names, notes } = checkPlan(plan, cwd);
    const files = await checkedArchives(dir, plan.version, names);
    await saveAssets(ledger, plan, archiveHashes(files));
    const checkPrevious = async () => {
        const ref = await api.request<{ ref: string; object: { type: string; sha: string } }>('git/ref/heads/main');
        if (ref.ref !== 'refs/heads/main' || ref.object.type !== 'commit') throw new Error('Не подтверждена основная ветка main');
        checkWorkflowAccess(ref.object.sha, plan.snapshot, cwd);
        if ((await latestStable(api)) !== plan.previous) throw new Error('Изменился предыдущий стабильный выпуск');
    };
    const guard = await ensureStableTag(api, plan, files, create, checkPrevious, cwd);
    const release = await publishDraft(api, plan.version, plan.snapshot, notes, files, async stage => {
        if (stage === 'cleanup') await checkPrevious();
        await guard();
        if (stage === 'create' || stage === 'publish') await checkPrevious();
    });
    await guard();
    if ((await latestStable(api)) !== plan.version) throw new Error('GitHub не подтвердил последний стабильный выпуск');
    await completeRelease(ledger, plan, release.id);
}

export async function releaseQueue(api: GitHub, start: string, ledger: Ledger, cwd = process.cwd()) {
    const rows = await mainHistory(api, start);
    return {
        repository: api.repository,
        ledger,
        rows,
        owner: (row: Activity) => directOwner(api, row),
        latest: () => latestStable(api),
        prepare: (event: MergeEvent, before: string, previous: string) => preparePlan(event, before, previous, cwd),
        confirm: (plan: StablePlan, assets: Record<string, string>) => confirmStable(api, plan, assets, cwd),
        async unused(version: string) {
            if ((await stableTag(api, version)) || (await api.release(version)))
                throw new Error(`Уже существует тег или выпуск ${version} без записи SHA-256`);
        }
    };
}

async function main() {
    const {
        GITHUB_REPOSITORY: repository,
        GITHUB_EVENT_NAME,
        GITHUB_EVENT_PATH,
        GH_TOKEN: token,
        GITHUB_OUTPUT,
        DSH_RELEASE_BASE_SHA: start,
        PARENT,
        VERSION,
        SNAPSHOT,
        RUNNER_TEMP
    } = process.env;
    const dispatch = GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.GITHUB_REF === 'refs/heads/main';
    if (!repository || !token || !GITHUB_EVENT_PATH || (!dispatch && GITHUB_EVENT_NAME !== 'pull_request_target') || !GITHUB_OUTPUT)
        throw new Error('Ожидается доверенное событие завершения PR или продолжение на main');
    if (!start) throw new Error('Сначала проверьте историю main в согласованной среде и задайте DSH_RELEASE_BASE_SHA');
    const api = new GitHub(repository, token);
    const mode = process.argv[2];
    const ledger = new ReleaseLedger(api, start);
    if (mode === 'register') {
        const payload = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
        const event = dispatch
            ? await recoveryEvent(api, payload, process.env.GITHUB_ACTOR ?? '', process.env.GITHUB_TRIGGERING_ACTOR ?? '')
            : closedEvent(repository, payload);
        if (!dispatch && !event) return;
        if (event && !(await register(await releaseQueue(api, start, ledger), event))) {
            console.log(`Прямой push или косвенно закрытый PR #${event.number}: стабильная сборка не назначается`);
            return;
        }
        appendFileSync(GITHUB_OUTPUT, `process=true\naudit=${event?.number ?? ''}\n`);
        return;
    }
    if (mode !== 'plan' && (mode !== 'publish' || !SNAPSHOT)) throw new Error('Неизвестный этап выпуска или отсутствует SHA');
    const queue = await releaseQueue(api, start, ledger);
    const selected = await selectRelease(queue, mode === 'publish' ? SNAPSHOT : undefined, Number(process.env.AUDIT_PR));
    if (!selected) {
        console.log('Новых выпусков нет. Зарегистрированные выпуски подтверждены.');
        return;
    }
    const { plan, more } = selected;
    console.log(`PR #${plan.number}: ${plan.before}..${plan.after} → ${plan.version}, снимок ${plan.snapshot}`);
    if (mode === 'plan') {
        appendFileSync(GITHUB_OUTPUT, `sha=${plan.after}\nversion=${plan.version}\nsnapshot=${plan.snapshot}\n`);
        return;
    }
    if (!RUNNER_TEMP || plan.version !== VERSION || plan.snapshot !== SNAPSHOT || plan.after !== PARENT)
        throw new Error('Выпуск не соответствует плану сборки');
    if (!selected.confirmed)
        await publishStable(
            api,
            plan,
            join(RUNNER_TEMP, 'stable-archives'),
            (oid, version) => sendTag(repository, token, oid, version),
            ledger
        );
    appendFileSync(GITHUB_OUTPUT, `more=${more}\n`);
}

if (import.meta.main) await main();
