import { describe, expect, test, vi } from 'vitest';
import { type Pull, syncDescription } from './pr-description.ts';

const repo = { full_name: 'owner/project' };
const head = { sha: 'a'.repeat(40), ref: 'feature/one', repo };
const base = { sha: 'b'.repeat(40), ref: 'main', repo };
const notes = '## Русский\n\n### Hub\n- Новое\n\n## English\n\n### Hub\n- New';
const block = (text: string) => `<!-- dsh-notes:start -->\n${text}\n<!-- dsh-notes:end -->`;

function fixture(body: string | null = null) {
    const pull: Pull = { number: 42, state: 'open', head, base, labels: [], body, merge_commit_sha: 'c'.repeat(40) };
    const write = vi.fn(async (text: string) => {
        pull.body = text;
        return pull;
    });
    return { pull, write, run: (text = notes) => syncDescription(pull, text, write) };
}

describe('Блок заметок в последнем прочитанном описании', () => {
    test('заполняет пустое описание, при повторе не делает второй PATCH', async () => {
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const api = fixture();
        await api.run();
        await api.run();
        expect(api.write.mock.calls).toEqual([[block(notes)]]);
        expect(log.mock.calls).toEqual([['В конец описания добавлен блок заметок.'], ['Описание не изменено: заметки уже актуальны.']]);
    });

    test('сохраняет ручной текст с обеих сторон блока и удаляет только сам блок без новых заметок', async () => {
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const api = fixture(`Правка\n${block('старые')}\nПодпись`);
        await api.run();
        expect(api.write.mock.calls).toEqual([[`Правка\n${block(notes)}\nПодпись`]]);
        expect(api.write).toHaveBeenCalledBefore(log);
        expect(log).toHaveBeenCalledExactlyOnceWith('В описании обновлён блок заметок.');
        await api.run('');
        expect(api.pull.body).toBe('Правка\n\nПодпись');
        await api.run('');
        expect(api.write).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenLastCalledWith('Описание не изменено: нет новых заметок и блока для удаления.');
    });

    test('безусловный PATCH может потерять правку после последнего чтения', async () => {
        const api = fixture(`Введение\n${block('старые')}`);
        api.write.mockImplementationOnce(async body => {
            api.pull.body = `Поздняя правка\n${block('старые')}`;
            expect(api.pull.body).toContain('Поздняя правка');
            api.pull.body = body;
            return api.pull;
        });
        await api.run();
        expect(api.pull.body).toBe(`Введение\n${block(notes)}`);
    });

    test('повреждённая граница при последнем чтении запрещает запись', async () => {
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const api = fixture('Текст\n<!-- dsh-notes:start -->');
        await expect(api.run()).rejects.toThrow(/границ/);
        expect(api.write).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });

    test.each(['ошибка API', 'чужой запрос', 'изменённый текст'])('не подтверждает запись: %s', async scenario => {
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const api = fixture();
        if (scenario === 'ошибка API') api.write.mockRejectedValueOnce(new Error('Ошибка API'));
        else
            api.write.mockResolvedValueOnce({
                ...api.pull,
                number: scenario === 'чужой запрос' ? 12 : 42,
                body: scenario === 'чужой запрос' ? block(notes) : 'чужой текст'
            });
        await expect(api.run()).rejects.toThrow();
        expect(log).not.toHaveBeenCalled();
    });
});
