import { describe, expect, test } from 'vitest';
import { updateNotesBlock } from './pr-notes-block.ts';

const start = '<!-- dsh-notes:start -->';
const end = '<!-- dsh-notes:end -->';
const notes = '## Русский\n\n### Hub\n-  Цена $1  \n\n## English\n\n### Hub\n- $&  ';
const block = `${start}\n${notes}\n${end}`;

describe('Блок заметок в описании PR', () => {
    test('обрамляет исходные заметки без переписывания и убирает блок при пропуске', () => {
        expect(updateNotesBlock('', notes)).toBe(block);
        expect(updateNotesBlock(block, notes)).toBe(block);
        expect(updateNotesBlock(block, '')).toBe('');
        expect(updateNotesBlock('', '')).toBe('');
    });

    test.each([
        ['Введение  ', '\n\n'],
        ['Введение\n', '\n'],
        ['Введение\r\n', '\n'],
        ['Введение\r\n\r\n', ''],
        ['Введение\n\n\n', '']
    ])('добавляет блок после пустой строки без накопления разделителей: %j', (body, separator) => {
        const added = body + separator + block;
        expect(updateNotesBlock(body, '')).toBe(body);
        expect(updateNotesBlock(body, notes)).toBe(added);
        const skipped = updateNotesBlock(added, '');
        expect(skipped).toBe(body + separator);
        expect(updateNotesBlock(skipped, notes)).toBe(added);
    });

    test('при замене и удалении сохраняет ручные правки вплотную к границам и переводы строк', () => {
        const before = '  Начало\r\n<!-- другое -->  ';
        const after = '  Конец\r\n\r\n';
        const body = `${before}${start}\r\nСтарый блок\r\n${end}${after}`;
        const updated = updateNotesBlock(body, notes);
        expect(updated).toBe(before + block + after);
        expect(updateNotesBlock(updated, notes)).toBe(updated);
        expect(updateNotesBlock(updated, '')).toBe(before + after);
    });

    test.each([
        start,
        end,
        end + start,
        start + block,
        block + end,
        block + block,
        '<!-- dsh-notes:stxrt -->\nстарое\n<!-- dsh-notes:emd -->',
        `<!-- dsh-notes:start-->${end}`,
        `<!-- dsh-notes:unknown -->${block}`,
        `${start}<!-- dsh-notes:extra -->${end}`,
        `${block}<!-- dsh-notes:`
    ])('отказывает при повреждённых границах даже при пропуске: %s', body => {
        expect(() => updateNotesBlock(body, notes)).toThrow(/границ|маркер/i);
        expect(() => updateNotesBlock(body, '')).toThrow(/границ|маркер/i);
    });

    test.each([start, end, '<!-- dsh-notes:typo -->'])('не вставляет служебный маркер из заметок: %s', marker => {
        expect(() => updateNotesBlock('', notes + marker)).toThrow(/маркер/i);
    });

    test.each([`\`${start}\` ручной текст \`${end}\``, `Текст \`${block}\``, `Начало ${start} пример ${end}`])(
        'сохраняет ручной пример с маркерами: %s',
        body => {
            expect(() => updateNotesBlock(body, notes)).toThrow(/маркер/i);
            expect(() => updateNotesBlock(body, '')).toThrow(/маркер/i);
        }
    );

    test.each(['> ', '  > > ', '    ', '\t', '- '])('не заменяет ручной пример с префиксом %j', prefix => {
        const body = [start, 'Ручной пример', end].map(line => prefix + line).join('\n');
        expect(() => updateNotesBlock(body, notes)).toThrow(/маркер/i);
        expect(() => updateNotesBlock(body, '')).toThrow(/маркер/i);
    });

    test.each(['```md', '~~~', '  ````'])('не меняет пример маркеров в блоке кода и не дописывает заметки внутрь %s', opening => {
        const closing = opening.trim().replace('md', '');
        const example = `${opening}\r\n${block}\r\n${closing}`;
        expect(() => updateNotesBlock(example, 'новый')).toThrow(/код/);
        expect(() => updateNotesBlock(example, '')).toThrow(/код/);
        expect(() => updateNotesBlock(`${opening}\nпример`, notes)).toThrow(/код/);
        const closed = `${opening}\nпример\n${closing}`;
        expect(updateNotesBlock(closed, notes)).toBe(`${closed}\n\n${block}`);
    });

    test('проверяет длину всего результата с ручным текстом, разделителем и маркерами', () => {
        const body = 'x'.repeat(65536 - block.length - 2);
        const full = updateNotesBlock(body, notes);
        expect(full).toHaveLength(65536);
        expect(() => updateNotesBlock(`${body}x`, notes)).toThrow(/65536/);
        expect(() => updateNotesBlock(full, `${notes}x`)).toThrow(/65536/);
    });
});
