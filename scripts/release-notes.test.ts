import { describe, expect, test } from 'vitest';
import { renderNotes } from './release-notes.ts';

function note(id: string, text: string) {
    return { path: `docs/changes/${id}.md`, content: new TextEncoder().encode(text) };
}

const ru = '## Русский\n### Hub\n- A';
const en = '## English\n### Hub\n- A1';
const a = note('a', `${ru}\n- A\n\n${en}\n- A1`);
const b = note('b', '## Русский\n###  Hub \n- B\n## English\n###  Hub \n- B1');
const c = note('c', '## Русский\n### hub\n- C\n## English\n### Other\n- C1');

describe('Объединение заметок о выпуске', () => {
    test('во всех шести порядках сохраняет повторы, регистр и отдельные группы каждого языка', () => {
        const expected =
            '## Русский\n\n### Hub\n- A\n- A\n- B\n\n### hub\n- C\n\n## English\n\n### Hub\n- A1\n- A1\n- B1\n\n### Other\n- C1';
        for (const files of [
            [a, b, c],
            [a, c, b],
            [b, a, c],
            [b, c, a],
            [c, a, b],
            [c, b, a]
        ]) {
            expect(renderNotes(files)).toBe(expected);
        }
    });

    test('после переноса a в базу оставляет только b и c', () => {
        expect(renderNotes([c, b])).toBe('## Русский\n\n### Hub\n- B\n\n### hub\n- C\n\n## English\n\n### Hub\n- B1\n\n### Other\n- C1');
    });

    test('сортирует полные пути по ASCII, а группы и пункты оставляет в порядке появления', () => {
        const first = note('a-1', '## Русский\n### Z\n- Я\n### Hub\n- Б\n### Z\n- А\n## English\n### Z\n- Z');
        expect(renderNotes([a, first])).toBe(
            '## Русский\n\n### Z\n- Я\n- А\n\n### Hub\n- Б\n- A\n- A\n\n## English\n\n### Z\n- Z\n\n### Hub\n- A1\n- A1'
        );
    });

    test('нормализует переводы строк и пустые строки, не переписывая пункты', () => {
        const file = note('d', `\r\n## Русский\r\n\r\n### Hub\r\n-  **Текст**  \r\n\r\n- Ещё\r\n\r\n${en}\n`);
        expect(renderNotes([file])).toBe('## Русский\n\n### Hub\n-  **Текст**  \n- Ещё\n\n## English\n\n### Hub\n- A1');
    });

    test('сохраняет видимый текст с решётками, дефисами и встроенным комментарием', () => {
        const text = '## Русский\n\n### C#\n- --help <!-- Hint -->\n\n## English\n\n### C#\n- `--help`';
        expect(renderNotes([note('inline', text)])).toBe(text);
    });

    test.each([
        'Syntax: `<!--`',
        '``<!-- ` ``',
        '`<br>`',
        '```ts```',
        '<https://example.invalid>',
        '[Help](https://example.invalid)',
        '<b>Text</b>'
    ])('оставляет видимую разметку без изменений: %s', text => {
        expect(renderNotes([note('inline', `${ru}\n- ${text}\n${en}`)])).toContain(`- ${text}\n`);
    });

    test('не склеивает два одноязычных файла в один двуязычный', () => {
        expect(() => renderNotes([note('r', ru), note('s', en)])).toThrow('docs/changes/r.md');
    });

    test('отклоняет неверный UTF-8 внутри допустимого пункта', () => {
        const bad = { path: b.path, content: Uint8Array.of(...b.content, 0xff) };
        expect(() => renderNotes([a, bad])).toThrow(b.path);
    });

    test.each([
        ['пустой файл', ''],
        ['обратный порядок языков', `${en}\n${ru}`],
        ['повтор языка', `${ru}\n${en}\n${en}`],
        ['пустой раздел', `${ru}\n## English`],
        ['пункт без заголовка', `## Русский\n- A\n${en}`],
        ['пустой заголовок', `${ru}\n###   \n- B\n${en}`],
        ['пустой заголовок с закрывающими решётками', `## Русский\n### ###\n- B\n${en}`],
        ['линия вместо пункта', `## Русский\n### Hub\n- - -\n${en}`],
        ['пустой вложенный список', `${ru}\n- -\n${en}`],
        ['пустой вложенный номер', `${ru}\n- 1.\n${en}`],
        ['разрыв строки', `${ru}\n- <br>\n${en}`],
        ['только теги', `${ru}\n- <b></b>\n${en}`],
        ['определение ссылки', `${ru}\n- [ref]: https://example.invalid\n${en}`],
        ['определение с пробелом в адресе', `${ru}\n- [ref]: <a b>\n${en}`],
        ['открывающий блок кода', `${ru}\n- \`\`\`ts\n${en}`],
        ['открывающий блок с тильдами', `${ru}\n- ~~~txt\n${en}`],
        ['служебный маркер внутри кода', `${ru}\n- \`<!-- dsh-notes:stxrt -->\`\n${en}`],
        ['скрытый пункт', `## Русский\n### Hub\n- <!-- Hidden -->\n${en}`],
        ['скрытый заголовок', `## Русский\n### <!-- Hidden -->\n- B\n${en}`],
        ['незакрытый комментарий', `${ru} <!--\n${en}`],
        ['заголовок без пунктов', `${ru}\n### Other\n${en}`],
        ['последний заголовок без пунктов', `${ru}\n${en}\n### Other`],
        ['пустой пункт', `${ru}\n-   \n${en}`],
        ['другой вид списка', `${ru}\n* B\n${en}`],
        ['продолжение пункта', `${ru}\n  продолжение\n${en}`],
        ['посторонний текст', `Введение\n${ru}\n${en}`],
        ['маркер в пункте', `${ru} <!-- dsh-notes:start -->\n${en}`],
        ['маркер в заголовке', `${ru}\n### X <!-- dsh-notes:end -->\n- B\n${en}`],
        ['неизвестный маркер', `${ru}\n${en} <!-- dsh-notes:stxrtx -->`]
    ])('указывает путь к ошибочному файлу: %s', (_, text) => {
        const bad = note('bad', text);
        expect(() => renderNotes([a, bad])).toThrow(bad.path);
    });

    test('release:skip разрешает отсутствие файлов, но не пропускает проверку имеющихся', () => {
        expect(() => renderNotes([])).toThrow();
        expect(renderNotes([], true)).toBe('');
        expect(renderNotes([a], true)).toBe(renderNotes([a]));
        expect(() => renderNotes([note('bad', ru)], true)).toThrow('docs/changes/bad.md');
    });

    test('отклоняет, а не обрезает общий текст свыше 65 536 символов', () => {
        const text = `${ru}${'x'.repeat(35_001)}\n${en}`;
        expect(() => renderNotes([note('a', text), note('b', text)])).toThrow(/65\s?536|лимит|превыш/i);
    });
});
