import { changes, context, mergedNotes, readChecked } from './pr-context.ts';
import { updateNotesBlock } from './pr-notes-block.ts';
import type { Pull } from './preview-run.ts';
import { notesPrefix } from './release-notes.ts';
import { report } from './release-summary.ts';

export type { Pull };

export async function syncDescription(pr: Pull, notes: string, write: (body: string) => Promise<Pull>) {
    if (pr.body !== null && typeof pr.body !== 'string') throw new Error('Не получен текст описания');
    const previous = pr.body ?? '';
    const body = updateNotesBlock(previous, notes);
    if (body === previous)
        return report(
            notes ? 'Описание не изменено: заметки уже актуальны.' : 'Описание не изменено: нет новых заметок и блока для удаления.'
        );
    const updated = await write(body);
    if (updated.number !== pr.number || (updated.body ?? '') !== body) throw new Error('GitHub не подтвердил текст описания');
    if (!notes) return report('Из описания удалён блок заметок: у этого запроса нет новых записей.');
    return report(previous.includes(notesPrefix) ? 'В описании обновлён блок заметок.' : 'В конец описания добавлен блок заметок.');
}

export async function describePull(env: NodeJS.ProcessEnv, cwd = process.cwd()) {
    const ctx = context(env, cwd);
    if (ctx.expected.source !== ctx.api.repository) throw new Error('Описание стороннего запроса менять нельзя');
    report(
        'Сверяем блок заметок текущего запроса из `docs/changes/`. Сохраняем ручной текст вне блока. Дождитесь обновления перед ручной правкой.'
    );
    const { project } = changes(ctx);
    const read = () => readChecked(ctx, project);
    const { notes, merge } = await mergedNotes(ctx, read);
    // PATCH не поддерживает условную запись. После последнего GET не выполняем промежуточных запросов.
    const latest = await read();
    if (latest.mergeable !== true || latest.merge_commit_sha !== merge) throw new Error('Перед обновлением описания изменилось слияние');
    await syncDescription(latest, notes, body => ctx.api.request<Pull>(`pulls/${latest.number}`, 'PATCH', { body }));
}

if (import.meta.main) {
    try {
        await describePull(process.env);
    } catch (error) {
        report('Не удалось подтвердить обновление описания. Проверьте ошибку шага и текущее описание перед повтором.');
        throw error;
    }
}
