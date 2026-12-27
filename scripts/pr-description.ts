import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { updateNotesBlock } from './pr-notes-block.ts';
import { MergeParentsChanged, notesPrefix, releaseNotes } from './release-notes.ts';
import { report } from './release-summary.ts';
import { type Label, releaseType } from './release-version.ts';

export interface Pull {
    number: number;
    state: string;
    body: string | null;
    head: { sha: string; ref: string; repo: { full_name: string } | null };
    base: { sha: string; ref: string; repo: { full_name: string } };
    labels: Label[];
    mergeable?: boolean | null;
    merge_commit_sha: string | null;
}

interface DescriptionIO {
    read(): Promise<Pull>;
    render(pr: Pull, skip: boolean): Promise<string | undefined>;
    current(): Promise<boolean>;
    write(body: string): Promise<void>;
}

function skipReason(pr: Pull, repository: string, number: number, head: string): string | undefined {
    if (pr.number !== number) return 'номер PR не совпадает с событием';
    if (pr.state !== 'open') return 'PR не открыт';
    if (pr.base.ref !== 'main') return 'целевая ветка не main';
    if (pr.base.repo.full_name !== repository || pr.head.repo?.full_name !== repository) return 'не подтверждён внутренний PR';
    if (pr.head.sha !== head || !/^[a-f0-9]{40}$/.test(head)) return 'не подтверждён исходный коммит PR';
    return undefined;
}

export function internalPull(pr: Pull, repository: string, number: number, head: string): boolean {
    return skipReason(pr, repository, number, head) === undefined;
}

export function labelSnapshot(pr: Pull): string {
    return JSON.stringify(pr.labels.map(label => label.name).toSorted());
}

export async function syncDescription(repository: string, number: number, head: string, io: DescriptionIO): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
        const pr = await io.read();
        const reason = skipReason(pr, repository, number, head);
        if (reason) return report(`Описание не изменено: ${reason}.`);
        const skip = releaseType(pr.labels) === 'skip';
        const notes = await io.render(pr, skip);
        if (notes === undefined) {
            if (attempt < 2) await delay(1000);
            continue;
        }
        if (!(await io.current())) return report('Описание не изменено: запуск устарел или не соответствует этому PR.');
        // После последнего GET не выполняем других запросов до PATCH: условная запись не поддерживается.
        const latest = await io.read();
        const changed = skipReason(latest, repository, number, head);
        if (changed) return report(`Описание не изменено: ${changed}.`);
        if (
            pr.base.sha !== latest.base.sha ||
            pr.merge_commit_sha !== latest.merge_commit_sha ||
            labelSnapshot(pr) !== labelSnapshot(latest)
        )
            continue;
        if (latest.body !== null && typeof latest.body !== 'string') throw new Error('Не получен текст описания PR');
        const previous = latest.body ?? '';
        const body = updateNotesBlock(previous, notes);
        if (body === previous)
            return report(
                notes ? 'Описание не изменено: заметки уже актуальны.' : 'Описание не изменено: нет новых заметок и блока для удаления.'
            );
        await io.write(body);
        if (!notes) return report('Из описания удалён блок заметок: при `release:skip` нет новых заметок.');
        return report(previous.includes(notesPrefix) ? 'В описании обновлён блок заметок.' : 'В конец описания добавлен блок заметок.');
    }
    throw new Error('Не удалось согласовать базу, слияние и метки PR за три попытки. Повторите проверку');
}

export interface DescriptionRun {
    id: number;
    run_number: number;
    run_attempt: number;
    event: string;
    path: string;
    status: string;
    display_title: string;
    created_at: string;
}

export interface RunList {
    total_count: number;
    workflow_runs: DescriptionRun[];
}

export async function currentDescriptionRun(
    number: number,
    id: number,
    attempt: number,
    run: DescriptionRun,
    list: (created: string, page: number) => Promise<RunList>
): Promise<boolean> {
    const title = `PR #${number}: pull_request_target`;
    if (
        run.id !== id ||
        run.run_attempt !== attempt ||
        run.event !== 'pull_request_target' ||
        run.status !== 'in_progress' ||
        run.path !== '.github/workflows/pr-validation.yml' ||
        run.display_title !== title ||
        !Number.isSafeInteger(run.run_number)
    )
        return false;
    return latestAttempt(run, list);
}

export async function latestAttempt(run: DescriptionRun, list: (created: string, page: number) => Promise<RunList>): Promise<boolean> {
    const { id, run_attempt: attempt, display_title: title } = run;
    // В pull_request_target у всех PR может быть один SHA основной ветки. Ищем по доверенному run-name.
    const seen = new Set<number>();
    const incomplete = new Error('Не удалось подтвердить актуальность запуска по списку Actions. Повторите проверку');
    let total: number | undefined;
    for (let page = 1; page <= 10; page++) {
        const result = await list(run.created_at, page);
        total ??= result.total_count;
        if (!Number.isSafeInteger(total) || total > 1000 || total !== result.total_count || !result.workflow_runs.length) throw incomplete;
        for (const other of result.workflow_runs) {
            if (seen.has(other.id) || !Number.isSafeInteger(other.run_number)) throw incomplete;
            seen.add(other.id);
            if (other.id === id && (other.run_attempt !== attempt || other.display_title !== title)) return false;
            if (other.display_title === title && other.run_number > run.run_number) return false;
        }
        if (seen.size >= total) {
            if (seen.size !== total || !seen.has(id)) throw incomplete;
            return true;
        }
    }
    throw incomplete;
}

// Получаем объекты пробного слияния без checkout. Скрипты и зависимости из PR не запускаются.
export function fetchMerge(number: number, token: string, cwd: string): string | undefined {
    const auth = Buffer.from(`x-access-token:${token}`).toString('base64');
    const result = spawnSync(
        'git',
        [
            '--config-env=http.extraHeader=DSH_FETCH_AUTH',
            'fetch',
            '--no-tags',
            '--no-recurse-submodules',
            '--depth=2',
            'origin',
            `refs/pull/${number}/merge`
        ],
        {
            cwd,
            env: { ...process.env, LC_ALL: 'C', DSH_FETCH_AUTH: `Authorization: Basic ${auth}`, GIT_TERMINAL_PROMPT: '0' },
            encoding: 'utf8'
        }
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
        if (result.stderr.includes(`couldn't find remote ref refs/pull/${number}/merge`)) return undefined;
        throw new Error(`Не удалось получить пробное слияние PR #${number} (git fetch: ${result.status})`);
    }
    return execFileSync('git', ['rev-parse', '--verify', 'FETCH_HEAD'], { cwd, encoding: 'utf8' }).trim();
}

export async function describePull(env: NodeJS.ProcessEnv, cwd = process.cwd()): Promise<void> {
    const { GITHUB_REPOSITORY: repository, GITHUB_EVENT_PATH: path, GH_TOKEN: token } = env;
    if (!repository || !path || !token || env.GITHUB_EVENT_NAME !== 'pull_request_target') throw new Error('Нужно доверенное событие PR');
    const event: { number: number; pull_request: Pull } = JSON.parse(readFileSync(path, 'utf8'));
    const number = event.number;
    const head = event.pull_request.head.sha;
    if (!Number.isSafeInteger(number) || number < 1) return report('Описание не изменено: неверный номер PR.');
    const reason = skipReason(event.pull_request, repository, number, head);
    if (reason) return report(`Описание не изменено: ${reason}.`);
    report(
        `В описании PR #${number} сверяем блок заметок из \`docs/changes/\` при открытии, повторном открытии, правке PR, изменении коммитов или меток. ` +
            'Сборку не ждём. Перед записью перечитываем описание и сохраняем ручной текст вне блока. Дождитесь завершения задания перед ручной правкой.'
    );
    const id = Number(env.GITHUB_RUN_ID);
    const attempt = Number(env.GITHUB_RUN_ATTEMPT);
    async function api<T>(resource: string, body?: string): Promise<T> {
        const response = await fetch(`https://api.github.com/repos/${repository}/${resource}`, {
            method: body === undefined ? 'GET' : 'PATCH',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' },
            ...(body === undefined ? {} : { body: JSON.stringify({ body }) }),
            redirect: 'error',
            signal: AbortSignal.timeout(30000)
        });
        if (!response.ok) throw new Error(`GitHub ${resource}: HTTP ${response.status}`);
        return (await response.json()) as T;
    }
    const pull = `pulls/${number}`;
    async function branch(name: string) {
        if (!name || name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Не указана ветка PR');
        const ref = await api<{ ref: string; object: { type: string; sha: string } }>(
            `git/ref/heads/${name.split('/').map(encodeURIComponent).join('/')}`
        );
        if (ref.ref !== `refs/heads/${name}` || ref.object.type !== 'commit' || !/^[a-f0-9]{40}$/.test(ref.object.sha))
            throw new Error('Не подтверждена ссылка ветки');
        return ref.object.sha;
    }
    await syncDescription(repository, number, head, {
        read: async () => {
            for (let i = 0; i < 3; i++) {
                // GET PR и пробное слияние могут согласованно отставать от ссылки main.
                // Само описание читаем последним, чтобы не расширять окно до PATCH.
                const source = event.pull_request.head.ref;
                const [main, tip] = await Promise.all([branch('main'), branch(source)]);
                const pr = await api<Pull>(pull);
                if (!internalPull(pr, repository, number, head)) return pr;
                if (pr.head.ref !== source || tip !== head) throw new Error('Исходная ветка PR изменилась. Дождитесь актуального запуска');
                if (pr.base.sha === main) {
                    if (pr.mergeable === false) throw new Error('Разрешите конфликт слияния PR перед обновлением описания');
                    if (pr.mergeable === true && pr.merge_commit_sha) return pr;
                }
                if (i < 2) await delay(1000);
            }
            throw new Error(
                'GitHub не подтвердил актуальную базу main и SHA предлагаемого слияния. Проверьте конфликты и повторите запуск'
            );
        },
        render: async (pr, skip) => {
            const merge = fetchMerge(number, token, cwd);
            if (!merge || merge !== pr.merge_commit_sha) return undefined;
            try {
                return releaseNotes(pr.base.sha, merge, { head, skip, cwd });
            } catch (error) {
                if (error instanceof MergeParentsChanged) return undefined;
                throw error;
            }
        },
        current: async () =>
            currentDescriptionRun(number, id, attempt, await api<DescriptionRun>(`actions/runs/${id}`), (created, page) =>
                api<RunList>(
                    `actions/workflows/pr-validation.yml/runs?event=pull_request_target&per_page=100&page=${page}&created=${encodeURIComponent(`>=${created}`)}`
                )
            ),
        write: async body => {
            const updated = await api<Pull>(pull, body);
            if ((updated.body ?? '') !== body) throw new Error('GitHub не подтвердил текст описания PR');
        }
    });
}

if (import.meta.main) {
    try {
        await describePull(process.env);
    } catch (error) {
        report('Не удалось подтвердить обновление описания. Проверьте ошибку шага и текущее описание PR перед повтором.');
        throw error;
    }
}
