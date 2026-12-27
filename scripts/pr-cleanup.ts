import { readFileSync } from 'node:fs';
import { GitHub } from './github-release.ts';
import type { Pull } from './pr-description.ts';
import { removePreview } from './preview-state.ts';
import { report } from './release-summary.ts';
import { previewTag, releaseType } from './release-version.ts';

interface CleanupPull extends Pull {
    merged: boolean;
}

interface CleanupEvent {
    action: string;
    number: number;
    pull_request: CleanupPull;
    changes?: { base?: { ref?: { from?: string } } };
}

const commit = /^(?!0{40}$)[a-f0-9]{40}$/;

async function removeForPull(api: GitHub, expected: CleanupPull, allowed: (pr: CleanupPull) => boolean) {
    const { number, head, base } = expected;
    if (!Number.isSafeInteger(number) || number < 1 || !commit.test(head.sha) || !/^(feature|bugfix)\//.test(head.ref))
        return report('Очистка пропущена: не подтверждены номер PR, коммит или ветка предварительного выпуска.');
    const matches = (pr: CleanupPull) =>
        pr.number === number &&
        pr.head.repo?.full_name === api.repository &&
        pr.base.repo.full_name === api.repository &&
        pr.head.ref === head.ref &&
        pr.head.sha === head.sha &&
        pr.base.ref === base.ref &&
        allowed(pr);
    if (!matches(expected)) return report('Очистка пропущена: репозиторий или состояние PR не соответствует ожидаемому событию.');
    report(`Проверяем принадлежность предварительного выпуска и тега PR #${number}. GitHub удаляет вложения вместе с выпуском.`);
    const obsolete = async () => matches(await api.request<CleanupPull>(`pulls/${number}`));
    await removePreview(api, number, obsolete, previewTag(head.ref));
    await removePreview(api, number, obsolete, `pr-${number}`);
}

// Только издатель после сверки стабильного выпуска знает, какое слияние можно очистить.
export async function cleanup(api: GitHub, number: number, confirmedMergeSha: string) {
    if (!Number.isSafeInteger(number) || number < 1 || !commit.test(confirmedMergeSha)) throw new Error('Нет подтверждённого слияния');
    report(`Сверяем PR #${number} со слиянием \`${confirmedMergeSha.slice(0, 12)}\` после проверки стабильного выпуска.`);
    const current = await api.request<CleanupPull>(`pulls/${number}`);
    await removeForPull(
        api,
        current,
        pr =>
            pr.number === number &&
            pr.state === 'closed' &&
            pr.merged === true &&
            pr.base.ref === 'main' &&
            pr.merge_commit_sha === confirmedMergeSha
    );
}

export async function cleanupEvent(api: GitHub, event: CleanupEvent) {
    report('Проверяем, разрешает ли событие PR удалить предварительный выпуск и его тег.');
    const source = event.pull_request;
    if (source.number !== event.number) return report('Очистка пропущена: номера PR не совпадают.');
    if (event.action === 'edited' && event.changes?.base?.ref?.from === 'main') {
        report('У PR изменилась целевая ветка. Проверим, что PR больше не направлен в `main`.');
        await removeForPull(api, source, pr => pr.state === 'open' && !!pr.base.ref && pr.base.ref !== 'main');
    } else if (event.action === 'closed' && source.merged === false) {
        report('PR закрыт без слияния. Стабильный выпуск не нужен.');
        await removeForPull(api, source, pr => pr.state === 'closed' && pr.merged === false);
    } else if (event.action === 'closed' && source.merged === true && source.merge_commit_sha && commit.test(source.merge_commit_sha)) {
        // Решение о пропуске зафиксировано при слиянии, даже если позже метку сняли.
        if (source.base.ref !== 'main') return report('Очистка пропущена: слияние выполнено не в `main`.');
        if (releaseType(source.labels) !== 'skip')
            return report('Очистка пропущена. Отдельное задание удалит предварительный выпуск только после проверки стабильного выпуска.');
        report('При слиянии PR была установлена метка `release:skip`. Стабильный выпуск не нужен.');
        await removeForPull(
            api,
            source,
            pr => pr.state === 'closed' && pr.merged === true && pr.merge_commit_sha === source.merge_commit_sha
        );
    } else report('Очистка пропущена: событие не подтверждает закрытие PR или смену целевой ветки.');
}

if (import.meta.main) {
    const { GITHUB_EVENT_PATH, GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
    if (!GITHUB_EVENT_PATH || GITHUB_EVENT_NAME !== 'pull_request_target' || !GITHUB_REPOSITORY || !GH_TOKEN)
        throw new Error('Нет события очистки PR');
    await cleanupEvent(new GitHub(GITHUB_REPOSITORY, GH_TOKEN), JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')));
}
