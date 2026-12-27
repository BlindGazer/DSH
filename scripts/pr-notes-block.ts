import { checkBodyLength, notesPrefix } from './release-notes.ts';

const start = `${notesPrefix}start -->`;
const end = `${notesPrefix}end -->`;

function checkPlacement(body: string): void {
    // Не заменяем пример внутри ограды Markdown и не добавляем блок внутрь незакрытой ограды.
    let fence = '';
    for (const line of body.split(/\r\n?|\n/)) {
        const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
        const run = marker?.[1];
        const rest = marker?.[2] ?? '';
        if (run && !fence && !(run.startsWith('`') && rest.includes('`'))) fence = run;
        else if (fence && run?.startsWith(fence) && !rest.trim()) fence = '';
        if (line.includes(notesPrefix)) {
            if (fence) throw new Error('Маркер заметок внутри блока кода');
            if (line.includes('`') || (line.includes(start) && !line.endsWith(start)) || (line.includes(end) && !line.startsWith(end)))
                throw new Error('Маркер заметок внутри ручного примера или строки кода');
            if (/^(?: {4}|[ \t]*\t| {0,3}(?:>|(?:[-+*]|\d+[.)])\s))/.test(line)) {
                throw new Error('Маркер заметок не должен находиться в цитате, списке или блоке с отступом');
            }
        }
        if (line.includes(end)) return;
    }
    if (fence) throw new Error('Перед заметками не закрыт блок кода');
}

export function updateNotesBlock(body: string, notes: string): string {
    if (notes.includes(notesPrefix)) throw new Error('Заметки содержат служебный маркер описания PR');
    const block = notes ? `${start}\n${notes}\n${end}` : '';
    const markers = body.split(notesPrefix).length - 1;
    if (!markers) {
        if (block) checkPlacement(body);
        if (!body || !block || /\n\r?\n$/.test(body)) return checkBodyLength(body + block);
        const separator = body.endsWith('\n') ? '\n' : '\n\n';
        return checkBodyLength(body + separator + block);
    }

    const from = body.indexOf(start);
    const to = body.indexOf(end);
    if (markers !== 2 || from === -1 || to < from) {
        throw new Error(`Повреждены границы заметок в описании PR: ожидается одна пара ${start} и ${end}`);
    }
    checkPlacement(body);
    return checkBodyLength(body.slice(0, from) + block + body.slice(to + end.length));
}
