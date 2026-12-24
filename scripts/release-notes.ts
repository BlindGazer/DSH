import { execFileSync } from 'node:child_process';

const languages = ['## Русский', '## English'] as const;
const directory = 'docs/changes';
export const notesPrefix = '<!-- dsh-notes:';

interface Fragment {
    readonly path: string;
    readonly content: Uint8Array;
}

interface Group {
    title: string;
    items: string[];
}

// Проверяем структуру однострочной заметки, не пытаясь воспроизвести весь рендерер GitHub.
// Маскируем парные серии обратных кавычек только для проверки. Исходный пункт остаётся прежним.
function inlineText(value: string, where: string): string {
    const parts = value.split(/(`+)/);
    const unpaired = new Set<string>();
    let text = '';
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i] ?? '';
        if (i % 2 && !unpaired.has(part)) {
            const end = parts.indexOf(part, i + 1);
            if (end !== -1) {
                text += 'code';
                i = end;
                continue;
            }
            unpaired.add(part);
        }
        text += part;
    }
    text = text.replaceAll(/<!--(?:(?!<!--).)*?-->/g, '');
    if (text.includes('<!--')) throw new Error(`${where}: незакрытый комментарий`);
    return text.replaceAll(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/gi, '').trim();
}

function hasBulletText(value: string): boolean {
    if (!value || /^(?:[-*+_>#\s]|\d{1,9}[.)])+$/.test(value)) return false;
    return !/^(?:`{3,}|~{3,}|\[[^\]]+\]:)/.test(value);
}

function parseFragment({ path, content }: Fragment): Group[][] {
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    } catch {
        throw new Error(`${path}: ожидается UTF-8`);
    }
    const sections: Group[][] = [];
    let items: string[] | undefined;
    const lines = text.split(/\r\n?|\n/);
    for (const [index, line] of lines.entries()) {
        const where = `${path}:${index + 1}`;
        if (line.includes(notesPrefix) || /<!--\s*DSH\b/i.test(line) || line.includes('\0') || /[\u2028\u2029]/.test(line)) {
            throw new Error(`${where}: служебный маркер или недопустимый символ`);
        }
        if (!line.trim()) continue;
        if (line.startsWith('- ') && items && hasBulletText(inlineText(line.slice(2), where))) {
            items.push(line);
            continue;
        }
        if (items?.length === 0) throw new Error(`${where}: под заголовком нужен непустой пункт «- »`);
        const section = sections.at(-1);
        if (line === languages[sections.length] && (!section || section.length)) {
            sections.push([]);
            items = undefined;
        } else if (section && line.startsWith('### ') && !/^#*$/.test(inlineText(line.slice(4), where))) {
            items = [];
            section.push({ title: line.slice(4).trim(), items });
        } else {
            throw new Error(`${where}: ожидается языковой раздел, непустой заголовок «### » или пункт «- »`);
        }
    }
    if (sections.length !== languages.length || !items?.length) {
        throw new Error(`${path}: нужны разделы «## Русский» и «## English» с заголовками и пунктами`);
    }
    return sections;
}

export function checkBodyLength(body: string): string {
    if (body.length > 65536) throw new Error('Описание превышает 65536 символов, сократите текст перед публикацией');
    return body;
}

export function renderNotes(files: readonly Fragment[], skip = false): string {
    if (!files.length && !skip) throw new Error(`Добавьте новую двуязычную заметку в ${directory}/`);
    if (!files.length) return '';
    const result = languages.map(heading => ({ heading, groups: new Map<string, string[]>() }));
    const seen = new Set<string>();
    for (const file of files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
        if (!/^docs\/changes\/[a-z0-9-]+\.md$/.test(file.path) || seen.has(file.path)) {
            throw new Error(`${JSON.stringify(file.path)}: ожидается уникальный путь docs/changes/<change-id>.md`);
        }
        seen.add(file.path);
        const sections = parseFragment(file);
        for (const [index, { groups }] of result.entries()) {
            for (const { title, items } of sections[index] ?? []) {
                const previous = groups.get(title);
                if (previous) {
                    for (const item of items) previous.push(item);
                } else groups.set(title, items);
            }
        }
    }
    const blocks: string[] = [];
    for (const { heading, groups } of result) {
        blocks.push(heading);
        for (const [title, items] of groups) blocks.push(`### ${title}\n${items.join('\n')}`);
    }
    return checkBodyLength(blocks.join('\n\n'));
}

interface NoteOptions {
    cwd?: string;
    head?: string;
    skip?: boolean;
}

export class MergeParentsChanged extends Error {}

export function releaseNotes(base: string, result: string, { cwd = process.cwd(), head, skip }: NoteOptions = {}): string {
    const git = (...args: string[]) =>
        execFileSync('git', ['--no-replace-objects', ...args], { cwd, stdio: 'pipe', maxBuffer: 16 * 1024 * 1024 });
    const inputs = head === undefined ? [base] : [base, head];
    const isCommit = (sha: string) => git('cat-file', '-t', sha).toString().trim() === 'commit';
    if (![result, ...inputs].every(sha => /^[a-f0-9]{40}$/.test(sha)) || !isCommit(result)) {
        throw new Error('Для заметок нужны точные SHA коммитов');
    }
    // REST может уже видеть новую базу, пока Git всё ещё отдаёт прежнее слияние без этой базы.
    if (head !== undefined) {
        if (git('rev-list', '--parents', '-1', result).toString().trim() !== `${result} ${base} ${head}`) {
            throw new MergeParentsChanged('Родители предлагаемого слияния не совпадают с базой и коммитом PR');
        }
    }
    if (!inputs.every(isCommit)) throw new Error('База и исходная ветка должны указывать на коммиты');
    if (head === undefined) git('merge-base', '--is-ancestor', base, result);

    // Сравниваем режим и объект, а не рабочую копию. Ссылки никогда не разыменовываем.
    function tree(sha: string) {
        const entries = new Map<string, string>();
        const docs = git('ls-tree', '--full-tree', sha, '--', 'docs').toString();
        if (docs && !docs.startsWith('040000 tree ')) throw new Error('docs: ожидается каталог Git');
        const raw = git('ls-tree', '-rz', '--full-tree', sha, '--', directory);
        let listing: string;
        try {
            listing = new TextDecoder('utf-8', { fatal: true }).decode(raw);
        } catch {
            throw new Error(`${directory}: имя файла не в UTF-8, коммит ${sha}`);
        }
        for (const row of listing.split('\0')) {
            if (!row) continue;
            const tab = row.indexOf('\t');
            entries.set(row.slice(tab + 1), row.slice(0, tab));
        }
        return entries;
    }
    const before = tree(base);
    const after = tree(result);
    const source = head === undefined ? undefined : tree(head);
    for (const [path, entry] of before) {
        if (after.get(path) !== entry) throw new Error(`${JSON.stringify(path)}: нельзя менять историческую заметку`);
    }
    const files: Fragment[] = [];
    for (const [path, entry] of after) {
        if (before.has(path)) continue;
        if (!/^100(?:644|755) blob /.test(entry)) throw new Error(`${JSON.stringify(path)}: нужен обычный файл`);
        if (source && source.get(path) !== entry) throw new Error(`${JSON.stringify(path)}: заметка не совпадает с коммитом PR`);
        files.push({
            path,
            get content() {
                try {
                    return git('cat-file', 'blob', entry.slice(-40));
                } catch (cause) {
                    throw new Error(`${path}: не удалось прочитать заметку из Git (лимит чтения 16 МиБ)`, { cause });
                }
            }
        });
    }
    return renderNotes(files, skip);
}

if (import.meta.main) {
    const [base = '', result = '', head, type] = process.argv.slice(2);
    if (head !== undefined && (!type || !['patch', 'minor', 'major', 'skip'].includes(type))) {
        throw new Error('Укажите тип выпуска PR: patch, minor, major или skip');
    }
    const text = releaseNotes(base, result, head === undefined ? {} : { head, skip: type === 'skip' });
    console.log(`Проверены заметки: ${text.length} символов`);
}
