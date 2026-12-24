import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test } from 'vitest';
import { releaseNotes } from './release-notes.ts';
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
