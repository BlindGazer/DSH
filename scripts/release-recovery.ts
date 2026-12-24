import type { GitHub } from './github-release.ts';
import { releaseType } from './release-version.ts';
import { commitId, type MergeEvent } from './stable-release.ts';

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function safeText(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value === value.trim() &&
        /[^\s\p{Cf}]/u.test(value) &&
        !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]|::|##\[/u.test(value)
    );
}

function parseRecovery(raw: unknown) {
    if (typeof raw !== 'string' || /[\r\n\u2028\u2029]/u.test(raw)) throw new Error('Ожидается одна строка JSON в recovery');
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        throw new Error('Некорректный JSON в recovery');
    }

    // JSON.parse скрывает повтор ключа и может округлить дробный номер PR. Вне строк нужны ровно пять полей и целый номер.
    const structure = raw.replace(/"(?:[^"\\]|\\.)*"/gu, '');
    if (!record(data) || structure.match(/:/g)?.length !== 5 || /[.eE]/.test(structure)) throw new Error('Некорректные поля recovery');
    const { number, before, after, labels, reason } = data;
    if (
        typeof number !== 'number' ||
        !Number.isSafeInteger(number) ||
        number < 1 ||
        typeof before !== 'string' ||
        typeof after !== 'string' ||
        !commitId.test(before) ||
        !commitId.test(after) ||
        before === '0'.repeat(40) ||
        after === '0'.repeat(40) ||
        before === after
    )
        throw new Error('Некорректный PR или диапазон в recovery');
    if (!safeText(reason)) throw new Error('Нужно обоснование сверки исходных меток в recovery');
    if (!Array.isArray(labels) || !labels.every(safeText) || new Set(labels).size !== labels.length)
        throw new Error('Некорректные исходные метки в recovery');
    const snapshot = labels.map(name => ({ name }));
    releaseType(snapshot);
    return { number, before, after, labels: snapshot, reason };
}

export async function recoveryEvent(
    api: GitHub,
    payload: unknown,
    actor: string,
    triggeringActor: string
): Promise<(MergeEvent & { before: string; review: { actor: string; reason: string } }) | undefined> {
    if (
        !record(payload) ||
        payload.ref !== 'refs/heads/main' ||
        !record(payload.repository) ||
        payload.repository.full_name !== api.repository ||
        payload.repository.default_branch !== 'main' ||
        !record(payload.sender) ||
        payload.sender.login !== actor ||
        typeof actor !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]*(?:\[bot\])?$/.test(actor)
    )
        throw new Error('Не подтверждены репозиторий, ветка main или автор workflow_dispatch');

    const { inputs } = payload;
    if (inputs === undefined || inputs === null) return;
    if (!record(inputs) || Object.keys(inputs).some(key => key !== 'recovery')) throw new Error('Неизвестные параметры workflow_dispatch');
    if (!Object.hasOwn(inputs, 'recovery') || inputs.recovery === '') return;
    if (actor !== triggeringActor) throw new Error('Ручную сверку должен повторить её автор');
    const { reason, ...event } = parseRecovery(inputs.recovery);
    const access = await api.request<{ permission: string; user?: { login: string } | null }>(
        `collaborators/${encodeURIComponent(actor)}/permission`
    );
    if (access?.permission !== 'admin' || (access.user !== undefined && access.user !== null && access.user.login !== actor))
        throw new Error('Для ручной сверки нужны подтверждённые права администратора репозитория');
    return { repository: api.repository, ...event, review: { actor, reason } };
}
