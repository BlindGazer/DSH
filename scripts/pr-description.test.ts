import { beforeEach, describe, expect, test, vi } from 'vitest';
import { type Pull, syncDescription } from './pr-description.ts';
import { report } from './release-summary.ts';

vi.mock('./release-summary.ts', () => ({ report: vi.fn() }));
beforeEach(() => {
    vi.mocked(report).mockClear();
});

const repository = 'owner/project';
const head = { sha: 'a'.repeat(40), ref: 'feature/one', repo: { full_name: repository } };
const base = { sha: 'b'.repeat(40), ref: 'main', repo: { full_name: repository } };
const notes = '## Русский\n\n### Hub\n- Новое\n\n## English\n\n### Hub\n- New';
const block = (text: string) => `<!-- dsh-notes:start -->\n${text}\n<!-- dsh-notes:end -->`;
const skip = [{ name: 'release:skip' }];

function fixture() {
    let pull: Pull = { number: 42, state: 'open', head, base, labels: [], body: null, merge_commit_sha: 'c'.repeat(40) };
    function update(change: Partial<Pull>) {
        pull = { ...pull, ...change };
    }
    const io = {
        read: vi.fn(async () => structuredClone(pull)),
        current: vi.fn(async () => true),
        render: vi.fn<(pr: Pull, skip: boolean) => Promise<string>>().mockResolvedValue(notes),
        write: vi.fn(async (body: string) => update({ body }))
    };
    return { ...io, update, run: () => syncDescription(repository, 42, head.sha, io) };
}

describe('Согласование описания PR перед записью', () => {
    test('заполняет пустое описание, при повторе не делает второй PATCH', async () => {
        const api = fixture();
        await api.run();
        await api.run();
        expect(api.write.mock.calls).toEqual([[block(notes)]]);
        expect(vi.mocked(report).mock.calls).toEqual([
            ['В конец описания добавлен блок заметок.'],
            ['Описание не изменено: заметки уже актуальны.']
        ]);
    });

    test('после проверки запуска накладывает заметки на свежий текст с обеих сторон блока', async () => {
        const api = fixture();
        api.update({ body: block('старые') });
        api.current.mockImplementationOnce(async () => {
            api.update({ body: `Правка\n${block('старые')}\nПодпись` });
            return true;
        });
        await api.run();
        expect(api.render).toHaveBeenCalledBefore(api.current);
        expect(api.write.mock.calls).toEqual([[`Правка\n${block(notes)}\nПодпись`]]);
        expect(api.write).toHaveBeenCalledBefore(vi.mocked(report));
        expect(report).toHaveBeenCalledExactlyOnceWith('В описании обновлён блок заметок.');
    });

    test('безусловный PATCH теряет правку после последнего чтения, даже если затем GET подтверждает запись', async () => {
        const api = fixture();
        api.update({ body: `Введение\n${block('старые')}` });
        api.write.mockImplementationOnce(async body => {
            api.update({ body: `Поздняя правка\n${block('старые')}` });
            expect((await api.read()).body).toContain('Поздняя правка');
            api.update({ body });
        });
        await api.run();
        expect((await api.read()).body).toBe(`Введение\n${block(notes)}`);
    });

    test('отказывается от записи, если при последнем чтении граница повреждена', async () => {
        const api = fixture();
        api.current.mockImplementationOnce(async () => {
            api.update({ body: 'Текст\n<!-- dsh-notes:start -->' });
            return true;
        });
        await expect(api.run()).rejects.toThrow(/границ/);
        expect(api.write).not.toHaveBeenCalled();
        expect(report).not.toHaveBeenCalled();
    });

    test('при смене базы с тем же head записывает только результат повторного расчёта', async () => {
        const api = fixture();
        const next = { ...base, sha: 'd'.repeat(40) };
        api.render.mockImplementation(async pr => {
            api.update({ base: next });
            return pr.base.sha === next.sha ? notes : 'устаревшие';
        });
        await api.run();
        expect(api.render.mock.calls.map(([pr]) => pr.base.sha)).toEqual([base.sha, next.sha]);
        expect(api.write.mock.calls).toEqual([[block(notes)]]);
    });

    test('учитывает новую release:skip без смены SHA и при отсутствии заметок убирает только блок', async () => {
        const api = fixture();
        api.update({ body: `Текст\n${block('старые')}\nПодпись` });
        api.render.mockImplementation(async (_, skipped) => {
            api.update({ labels: skip });
            return skipped ? '' : notes;
        });
        await api.run();
        expect(api.render.mock.calls.map(([pr, skipped]) => [pr.labels, skipped])).toEqual([
            [[], false],
            [skip, true]
        ]);
        expect(api.write.mock.calls).toEqual([['Текст\n\nПодпись']]);
        expect(report).toHaveBeenCalledExactlyOnceWith('Из описания удалён блок заметок: при `release:skip` нет новых заметок.');
        await api.run();
        expect(api.write).toHaveBeenCalledOnce();
        expect(report).toHaveBeenLastCalledWith('Описание не изменено: нет новых заметок и блока для удаления.');
    });

    test('при непрерывном смещении базы останавливается после трёх расчётов без PATCH', async () => {
        const api = fixture();
        let attempt = 0;
        api.render.mockImplementation(async () => {
            if (++attempt > 3) throw new Error('Лишняя попытка');
            api.update({ base: { ...base, sha: String(attempt).repeat(40) } });
            return notes;
        });
        await expect(api.run()).rejects.toThrow();
        expect(api.render).toHaveBeenCalledTimes(3);
        expect(api.write).not.toHaveBeenCalled();
    });

    test.each([
        ['другой head', { head: { ...head, sha: 'e'.repeat(40) } }],
        ['форк', { head: { ...head, repo: { full_name: 'fork/project' } } }],
        ['удалённый репозиторий', { head: { ...head, repo: null } }],
        ['другая целевая ветка', { base: { ...base, ref: 'dev' } }],
        ['закрытый PR', { state: 'closed' }]
    ] as const)('%s: пропускает и при первом чтении, и при изменении после расчёта', async (_, change) => {
        const initial = fixture();
        initial.update(change);
        await initial.run();
        expect(initial.render).not.toHaveBeenCalled();
        expect(initial.write).not.toHaveBeenCalled();

        const late = fixture();
        late.render.mockImplementationOnce(async () => {
            late.update(change);
            return notes;
        });
        await late.run();
        expect(late.render).toHaveBeenCalledOnce();
        expect(late.write).not.toHaveBeenCalled();
        expect(report).toHaveBeenCalledTimes(2);
        expect(report).toHaveBeenCalledWith(expect.stringMatching(/^Описание не изменено: .+\.$/));
    });

    test('устаревший запуск не заменяет результат нового на том же head', async () => {
        const api = fixture();
        api.current.mockImplementationOnce(async () => {
            api.update({ body: block('новее') });
            return false;
        });
        await api.run();
        expect(api.write).not.toHaveBeenCalled();
        expect((await api.read()).body).toBe(block('новее'));
        expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('запуск устарел'));
    });

    test('повторно проверяет актуальность запуска после пересчёта', async () => {
        const api = fixture();
        api.current.mockImplementationOnce(async () => {
            api.update({ labels: [{ name: 'release:minor' }] });
            return true;
        });
        api.current.mockResolvedValue(false);
        await api.run();
        expect(api.render).toHaveBeenCalledTimes(2);
        expect(api.current).toHaveBeenCalledTimes(2);
        expect(api.write).not.toHaveBeenCalled();
    });

    test('конфликт меток, появившийся при расчёте, приводит к ошибке без записи', async () => {
        const api = fixture();
        api.render.mockImplementationOnce(async () => {
            api.update({ labels: [...skip, { name: 'release:major' }] });
            return notes;
        });
        await expect(api.run()).rejects.toThrow(/Конфликт.*release:/);
        expect(api.write).not.toHaveBeenCalled();
    });

    test.each(['read', 'render', 'current', 'write'] as const)('не скрывает ошибку %s', async method => {
        const api = fixture();
        api[method].mockRejectedValueOnce(new Error('Ошибка API'));
        await expect(api.run()).rejects.toThrow('Ошибка API');
        expect(api.write).toHaveBeenCalledTimes(method === 'write' ? 1 : 0);
        expect(report).not.toHaveBeenCalled();
    });

    test('при отказе последнего GET не использует первый снимок как запасной', async () => {
        const api = fixture();
        api.current.mockImplementationOnce(async () => {
            api.read.mockRejectedValueOnce(new Error('GET 503'));
            return true;
        });
        await expect(api.run()).rejects.toThrow('GET 503');
        expect(api.write).not.toHaveBeenCalled();
    });
});
