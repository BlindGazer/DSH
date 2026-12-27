import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test } from 'vitest';
import { currentNotes, releaseNotes } from './release-notes.ts';
import { createTemporary } from './temporary.ts';

const journal = 'docs/changelog.md';
const a = 'docs/changes/a.md';
const b = 'docs/changes/b-2.md';
const c = 'docs/changes/c.md';
const note = (id: string) => `## Русский\n### Hub\n- ${id}\n\n## English\n### Hub\n- ${id}1\n`;
const items = (text: string) => text.split('\n').filter(line => line.startsWith('- '));

function fixture() {
    const { path: cwd, remove } = createTemporary('tests');
    onTestFinished(remove);
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '--quiet', '--template=', '-b', 'main');

    // Формируем индекс без checkout: ссылки не требуют привилегий Windows и не разыменовываются.
    function add(path: string, text: string, mode = '100644') {
        const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd, input: text, encoding: 'utf8' }).trim();
        git('update-index', '--add', '--cacheinfo', mode, blob, path);
    }
    function commit(...parents: string[]) {
        const args = parents.flatMap(sha => ['-p', sha]);
        return git(
            '-c',
            'user.name=Test',
            '-c',
            'user.email=test@example.invalid',
            'commit-tree',
            git('write-tree'),
            ...args,
            '-m',
            'test'
        );
    }
    return { cwd, git, add, commit, base: commit() };
}

describe('Отбор заметок по деревьям Git', () => {
    test('до слияния отклоняет переполнение общего описания при допустимой собственной заметке', () => {
        const { cwd, add, commit, base } = fixture();
        add(a, note('a'.repeat(20000)));
        const main = commit(base);
        add(b, note('b'.repeat(15000)));
        const head = commit(main);
        const merge = commit(main, head);
        expect(currentNotes(main, merge, { cwd, head, skip: true }).length).toBeLessThan(65536);
        expect(() => currentNotes(main, merge, { cwd, head, previous: base, skip: true })).toThrow(/65536/);
        expect(() => currentNotes(main, merge, { cwd, head, previous: base })).toThrow(/65536/);
    }, 15000);

    test('пробное слияние наследует журнал из main, но не даёт новых заметок', () => {
        const { cwd, git, add, commit, base } = fixture();
        add('code.ts', 'export {};');
        const head = commit(base);
        git('read-tree', base);
        add(journal, note('Old'));
        const main = commit(base);
        add('code.ts', 'export {};');
        const result = commit(main, head);
        expect(git('rev-parse', `${result}:${journal}`)).toBe(git('rev-parse', `${main}:${journal}`));
        expect(() => releaseNotes(main, result, { cwd, head })).toThrow();
        expect(releaseNotes(main, result, { cwd, head, skip: true })).toBe('');
    });

    test('после rebase берёт весь диапазон до результата, даже когда main уже указывает на него', () => {
        const { cwd, git, add, commit, base } = fixture();
        add(journal, note('Old'));
        add(a, note('A'));
        const first = commit(base);
        add('code.ts', 'export {};');
        const result = commit(first);
        git('update-ref', 'refs/heads/main', result);
        expect(git('diff', '--name-only', base, result)).toContain(journal);
        expect(git('diff', '--name-only', 'main', result)).toBe('');
        expect(items(releaseNotes(base, result, { cwd }))).toEqual(['- A', '- A1']);

        add(a, note('Later'));
        git('update-ref', 'refs/heads/main', commit(result));
        mkdirSync(join(cwd, 'docs/changes'), { recursive: true });
        writeFileSync(join(cwd, a), note('Local'));
        expect(items(releaseNotes(base, result, { cwd, skip: true }))).toEqual(['- A', '- A1']);
    });

    test('исключает подмешанные из main файлы и пересчитывает состав при смене базы без смены head', () => {
        const { cwd, git, add, commit, base } = fixture();
        add('docs/changes/old.md', note('Old'));
        const main = commit(base);
        git('read-tree', base);
        add(a, note('A'));
        add(b, note('B'));
        add(c, note('C'));
        const feature = commit(base);
        add('docs/changes/old.md', note('Old'));
        const head = commit(feature, main);
        const initial = releaseNotes(main, commit(main, head), { cwd, head });
        expect(items(initial)).toEqual(['- A', '- B', '- C', '- A1', '- B1', '- C1']);

        git('read-tree', main);
        add(a, note('A'));
        const next = commit(main);
        git('read-tree', head);
        const updated = releaseNotes(next, commit(next, head), { cwd, head });
        expect(items(updated)).toEqual(['- B', '- C', '- B1', '- C1']);
    });

    test.each(['правка', 'переименование', 'удаление'])('запрещает менять историю: %s', action => {
        const { cwd, git, add, commit, base } = fixture();
        add(a, note('A'));
        const main = commit(base);
        if (action === 'правка') add(a, note('Changed'));
        else git('update-index', '--force-remove', a);
        if (action === 'переименование') add(b, note('A'));
        add(c, note('C'));
        const result = commit(main);
        expect(() => releaseNotes(main, result, { cwd })).toThrow(a);
    });

    test.each(['Bad.md', 'x_y.md', 'a.txt', 'x/y.md', '.hidden.md', 'имя.md'])('отклоняет путь %s даже с skip', name => {
        const { cwd, add, commit, base } = fixture();
        const path = `docs/changes/${name}`;
        add(a, note('A'));
        add(path, note('Bad'));
        const result = commit(base);
        expect(() => releaseNotes(base, result, { cwd, skip: true })).toThrow(path);
    });

    test.each(['120000', '160000'])('запрещает ссылку с режимом %s', mode => {
        const { cwd, git, add, commit, base } = fixture();
        if (mode === '120000') add(a, note('A'), mode);
        else git('update-index', '--add', '--cacheinfo', mode, base, a);
        const result = commit(base);
        expect(() => releaseNotes(base, result, { cwd })).toThrow(a);
    });

    test.each(['docs', 'docs/changes'])('запрещает ссылку вместо каталога %s даже при skip', path => {
        const { cwd, add, commit, base } = fixture();
        add(path, '../../other', '120000');
        const result = commit(base);
        expect(() => releaseNotes(base, result, { cwd, skip: true })).toThrow(path);
    });

    test('не отождествляет невалидный байт пути со знаком замены UTF-8 при переименовании', () => {
        const { cwd, git, commit } = fixture();
        const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd, input: note('A'), encoding: 'utf8' }).trim();
        function index(bytes: Buffer) {
            git('read-tree', '--empty');
            const input = Buffer.concat([Buffer.from(`100644 ${blob}\tdocs/changes/a`), bytes, Buffer.from('.md\0')]);
            execFileSync('git', ['update-index', '-z', '--index-info'], { cwd, input });
        }
        index(Buffer.of(255));
        const base = commit();
        index(Buffer.from('\ufffd'));
        const result = commit(base);
        expect(() => releaseNotes(base, result, { cwd, skip: true })).toThrow('docs/changes');
    });

    test('сверяет содержимое с head для Pre-release, но для Release читает результат разрешения конфликта', () => {
        const { cwd, add, commit, base } = fixture();
        add(a, note('A'));
        const head = commit(base);
        add(a, note('Resolved'));
        const result = commit(base, head);
        expect(() => releaseNotes(base, result, { cwd, head })).toThrow(a);
        expect(items(releaseNotes(base, result, { cwd }))).toEqual(['- Resolved', '- Resolved1']);
    });

    test('не принимает подмену родителей, несвязанный диапазон, имя ветки или отсутствующий SHA', () => {
        const { cwd, git, add, commit, base } = fixture();
        add(a, note('A'));
        const head = commit(base);
        const result = commit(base, head);
        git('update-ref', 'refs/heads/main', result);
        const unrelated = commit();
        const reversed = commit(head, base);
        expect(() => releaseNotes(base, result, { cwd, head: unrelated })).toThrow();
        expect(() => releaseNotes(base, reversed, { cwd, head })).toThrow();
        expect(() => releaseNotes(base, unrelated, { cwd })).toThrow();
        expect(() => releaseNotes(base, 'main', { cwd })).toThrow();
        expect(() => releaseNotes(base.slice(0, 10), result, { cwd })).toThrow();
        expect(() => releaseNotes(base, 'f'.repeat(40), { cwd, skip: true })).toThrow();
    });
});

const root = 'package.json';
const plugin = 'packages/dsh-example/package.json';
const manifest = (version: string) => JSON.stringify({ extra: { version: '1.0.0' }, version });

function deferred() {
    const history = fixture();
    const { add, commit } = history;
    function version(value: string) {
        add(root, manifest(value));
        add(plugin, manifest(value));
    }
    version('1.1.2');
    const previous = commit(history.base);
    add(a, note('A'));
    const first = commit(previous);
    add(b, note('B'));
    const base = commit(first);
    return { ...history, version, previous, base };
}

describe('Заметки запроса и диапазон стабильного выпуска', () => {
    test('повышение версии выпускает две накопленные записи без подмешивания в описание и следующий выпуск', () => {
        const { cwd, version, previous, base, add, commit } = deferred();
        version('1.1.3');
        const head = commit(base);
        const result = commit(base, head);
        expect(currentNotes(base, result, { cwd, previous, head })).toBe('');
        expect(currentNotes(base, result, { cwd, previous })).toBe('');
        expect(items(releaseNotes(previous, result, { cwd }))).toEqual(['- A', '- B', '- A1', '- B1']);
        add(c, note('C'));
        version('1.1.4');
        const after = commit(result);
        expect(items(releaseNotes(result, after, { cwd }))).toEqual(['- C', '- C1']);
    });

    test('повышение с изменением кода требует свою заметку, даже когда в main уже есть другие', () => {
        const { cwd, version, previous, base, add, commit } = deferred();
        version('1.1.3');
        add('src/app.ts', 'export {};');
        const head = commit(base);
        const result = commit(base, head);
        expect(() => currentNotes(base, result, { cwd, previous, head })).toThrow(/заметку/);
        expect(() => currentNotes(base, result, { cwd, previous })).toThrow(/заметку/);
        add(c, note('C'));
        const next = commit(head);
        const merge = commit(base, next);
        expect(items(currentNotes(base, merge, { cwd, previous, head: next }))).toEqual(['- C', '- C1']);
        expect(items(releaseNotes(previous, merge, { cwd }))).toEqual(['- A', '- B', '- C', '- A1', '- B1', '- C1']);
    });

    test('повышение без накопленных записей или подтверждённой границы требует свою заметку до слияния', () => {
        const { cwd, version, base, commit } = deferred();
        version('1.1.3');
        const head = commit(base);
        const result = commit(base, head);
        expect(() => currentNotes(base, result, { cwd, head })).toThrow(/заметку/);
        expect(() => currentNotes(base, result, { cwd, head, previous: base })).toThrow(/заметку/);
    });

    test.each(['вложенная версия', 'пробел', 'права', 'ссылка', 'новый пакет', 'частичное повышение', 'понижение'])(
        'не разрешает исключение при изменении: %s',
        kind => {
            const { cwd, version, base, previous, add, commit } = deferred();
            version('1.1.3');
            if (kind === 'вложенная версия') add(plugin, manifest('1.1.3').replace('1.0.0', '1.0.1'));
            if (kind === 'пробел') add(root, `${manifest('1.1.3')} `);
            if (kind === 'права') add(plugin, manifest('1.1.3'), '100755');
            if (kind === 'ссылка') add(plugin, '../../package.json', '120000');
            if (kind === 'новый пакет') add('packages/dsh-new/package.json', manifest('1.1.3'));
            if (kind === 'частичное повышение') add(plugin, manifest('1.1.2'));
            if (kind === 'понижение') version('1.1.1');
            const after = commit(base);
            expect(() => currentNotes(base, after, { cwd, previous })).toThrow();
        }
    );

    test('слияние с одним изменением версии не скрывает лишние правки исходной ветки', () => {
        const { cwd, version, base, previous, add, git, commit } = deferred();
        version('1.1.3');
        add('code.ts', 'export {};');
        const head = commit(base);
        git('update-index', '--force-remove', 'code.ts');
        const result = commit(base, head);
        expect(() => currentNotes(base, result, { cwd, previous, head })).toThrow(/Исходная ветка/);
    });

    test('пропуск не скрывает некорректную заметку из исходной ветки, потерянную при слиянии', () => {
        const { cwd, add, base, git, commit } = fixture();
        add(a, '## Русский');
        const head = commit(base);
        git('read-tree', base);
        const result = commit(base, head);
        expect(() => currentNotes(base, result, { cwd, head, skip: true })).toThrow(a);
    });

    test('учитывает повышение в отставшей ветке отдельно от новых записей основной ветки', () => {
        const { cwd, git, version, previous, base, commit } = deferred();
        git('read-tree', previous);
        version('1.1.3');
        const head = commit(previous);
        git('read-tree', base);
        version('1.1.3');
        const result = commit(base, head);
        expect(currentNotes(base, result, { cwd, head, previous })).toBe('');
    });

    test('без публикации допускает отсутствие заметки, но проверяет новую и защищает историческую', () => {
        const { cwd, base, commit, add } = deferred();
        add('src/app.ts', 'export {};');
        const after = commit(base);
        expect(currentNotes(base, after, { cwd, skip: true })).toBe('');
        expect(() => currentNotes(base, after, { cwd })).toThrow(/заметку/);
        add(c, '## Русский');
        const bad = commit(after);
        expect(() => currentNotes(base, bad, { cwd, skip: true })).toThrow(c);
        add(c, note('C'));
        add(a, note('Changed'));
        const changed = commit(bad);
        expect(() => currentNotes(base, changed, { cwd, skip: true })).toThrow(a);
    });

    test('команда разделяет публикацию, пропуск и накопление, отказывается от прежних типов повышения', () => {
        const { cwd, base, previous, commit, version } = deferred();
        version('1.1.3');
        const head = commit(base);
        const result = commit(base, head);
        const run = (...args: string[]) =>
            spawnSync(process.execPath, [join(import.meta.dirname, 'release-notes.ts'), ...args], { cwd, encoding: 'utf8' });
        expect(run(base, result, head, 'publish', previous)).toMatchObject({ status: 0, stdout: expect.stringContaining('0 символов') });
        expect(run(base, result, head, 'skip').status).toBe(0);
        expect(run(base, result, head, 'minor').status).toBe(1);
        expect(run(previous, result).status).toBe(0);
    });
});
