import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { classifyPaths, selectChanges } from './pr-changes.ts';
import { createTemporary } from './temporary.ts';

const paths = (...names: string[]) => classifyPaths(Buffer.from(`${names.join('\0')}\0`));

test('короткий путь только для документации, инструкций и скриптов', () => {
    const docs = ['README.md', 'packages/a/docs/Guide.md', 'docs/a.png', 'openspec/config.yaml', 'agents/rules/test.md'];
    const scripts = ['scripts/check.ts', '.github/workflows/release.yml', 'packages/a/scripts/run.ts'];
    for (const files of [docs, scripts, [...docs, ...scripts]]) {
        expect(paths(...files)).toMatchObject({ project: false, reason: expect.stringContaining('не нужны') });
    }
    expect(paths('scripts/release-version.ts', 'packages/a/src/app.ts')).toMatchObject({ project: true, tooling: true });
    for (const file of [
        'package.json',
        'packages/a/package.json',
        'pnpm-lock.yaml',
        'packages/a/examples/index.ts',
        'x.test.ts',
        'configs/build.ts',
        'packages/a/assets/a.png',
        'unknown',
        'a.md\nx'
    ]) {
        expect(paths(...docs, file).project, file).toBe(true);
    }
});

test('не обрезает длинный список и не принимает незавершённый вывод', () => {
    const many = Array.from({ length: 12000 }, (_, i) => `docs/${i}.md`);
    expect(paths(...many, 'packages/a/src/index.ts').project).toBe(true);
    for (const data of [Buffer.from('docs/x.md\0y'), Buffer.from('a\0\0'), Buffer.from([255, 0])]) {
        expect(() => classifyPaths(data)).toThrow();
    }
});

test('сравнивает с общей базой, учитывает ранний коммит, удаление и обе стороны переноса', () => {
    using dir = createTemporary('tests');
    const cwd = dir.path;
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd, encoding: 'utf8' }).trim();
    function save() {
        git('add', '-A');
        git('commit', '-qm', 'test');
        return git('rev-parse', 'HEAD');
    }
    git('init', '--quiet', '--template=', '-b', 'main');
    writeFileSync(join(cwd, 'a.ts'), 'export {};');
    const base = save();
    writeFileSync(join(cwd, 'main.ts'), 'export {};');
    const main = save();
    git('switch', '-q', '-c', 'topic', base);
    mkdirSync(join(cwd, 'docs'));
    writeFileSync(join(cwd, 'docs', 'a.md'), 'Guide');
    expect(selectChanges(main, save(), cwd).project).toBe(false);
    git('mv', 'a.ts', 'docs/a.ts');
    expect(selectChanges(main, save(), cwd).project).toBe(true);
    writeFileSync(join(cwd, 'docs', 'a.md'), 'More');
    expect(selectChanges(main, save(), cwd).project).toBe(true);
    git('rm', '-q', 'docs/a.ts');
    expect(selectChanges(main, save(), cwd).project).toBe(true);
    expect(() => selectChanges(main, 'HEAD', cwd)).toThrow();
    writeFileSync(join(cwd, '.git', 'shallow'), `${base}\n`);
    expect(() => selectChanges(main, base, cwd)).toThrow(/история/);
});
