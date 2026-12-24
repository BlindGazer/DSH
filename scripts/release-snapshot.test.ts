import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test } from 'vitest';
import { releaseSnapshot } from './release-snapshot.ts';
import { createTemporary } from './temporary.ts';

const root = 'package.json';
const plugin = 'packages/example/package.json';
const library = 'packages/библиотека 1/package.json';
const base = '2.0.9';
const target = '1.2.0';
const manifest = (version: string) =>
    `{\r\n  "name":"version", "metadata":[{"version":"2.0.9"}], "ver\\u0073ion" : "${version}",\r\n  "dependencies":{"lib":"2.0.9"}\r\n}\r\n`;

function fixture() {
    const { path: cwd, remove } = createTemporary('tests');
    onTestFinished(remove);
    const read = (path: string) => readFileSync(join(cwd, path));
    const env = { ...process.env, GIT_AUTHOR_DATE: '1700000000 +0300', GIT_COMMITTER_DATE: '1710000000 -0700' };
    const git = (...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
    git('init', '-q', '--template=', '-b', 'main');
    git('config', 'core.autocrlf', 'false');
    function add(path: string, input: string | Buffer, mode = '100644') {
        const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd, input, encoding: 'utf8' }).trim();
        git('update-index', '--add', '--cacheinfo', mode, blob, path);
    }
    function commit() {
        return git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit-tree', git('write-tree'), '-m', 'parent');
    }
    function parent() {
        add(root, manifest(base));
        add(plugin, manifest(base), '100755');
        add(library, manifest(base));
        add('packages/example/nested/package.json', '{"version":"3.4.5"}');
        add('README.md', 'no changes');
        const sha = commit();
        git('update-ref', 'refs/heads/main', sha);
        return sha;
    }
    const run = (...args: string[]) =>
        spawnSync(process.execPath, [join(import.meta.dirname, 'release-snapshot.ts'), ...args], { cwd, env });
    return { cwd, git, add, commit, parent, read, run };
}

describe('Стабильный снимок Git', () => {
    test('требует полный SHA коммита и стабильный номер', () => {
        const { cwd, git, parent } = fixture();
        const sha = parent();
        for (const ref of ['HEAD', sha.slice(0, 7), git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `HEAD:${root}`)]) {
            expect(() => releaseSnapshot(ref, target, cwd)).toThrow();
        }
        for (const version of ['v1.2.3', '1.2.3-pr.2.3.1', '1.02.3', '']) {
            expect(() => releaseSnapshot(sha, version, cwd)).toThrow();
        }
    });

    test.each([
        [root, manifest('1.2.3-rc.1')],
        [plugin, manifest('1.2.3')],
        [library, '{'],
        [root, '{"version":0,"version":"2.0.9"}'],
        [plugin, '{"nested":{"version":"2.0.9"}}'],
        [library, Buffer.concat([Buffer.from('{"version":"2.0.9","name":"'), Buffer.from([0xff]), Buffer.from('"}')])]
    ] as const)('отклоняет повреждённую или несогласованную базу %#', (path, source) => {
        const { cwd, add, parent, commit } = fixture();
        parent();
        add(path, source);
        const invalid = commit();
        expect(() => releaseSnapshot(invalid, base, cwd)).toThrow(path);
    });

    test.each([root, plugin, 'packages/linked'])('не пропускает ссылку %s даже при наличии обычного пакета', path => {
        const { cwd, parent, add, commit } = fixture();
        parent();
        add(path, 'example', '120000');
        const invalid = commit();
        expect(() => releaseSnapshot(invalid, target, cwd)).toThrow(path);
    });

    test('требует корень и хотя бы один пакет первого уровня', () => {
        const { cwd, add, commit } = fixture();
        add('packages/plugin/nested/package.json', manifest(base));
        const missing = commit();
        expect(() => releaseSnapshot(missing, target, cwd)).toThrow(/package.json/);
        add(root, manifest(base));
        const nestedOnly = commit();
        expect(() => releaseSnapshot(nestedOnly, target, cwd)).toThrow(/packages/);
    });

    test('меняет только версии в объектах родителя, не затрагивая индекс, рабочие файлы и ссылки', () => {
        const { cwd, git, parent, add, commit, read } = fixture();
        const sha = parent();
        add(root, 'later main');
        const later = commit();
        git('update-ref', 'refs/heads/main', later);
        git('update-ref', 'refs/heads/feature', sha);
        git('replace', sha, later);
        add(root, 'staged');
        writeFileSync(join(cwd, root), 'dirty');
        const index = read('.git/index');
        const refs = git('show-ref', '--head');
        const snapshot = releaseSnapshot(sha, target, cwd);
        expect(read('.git/index')).toEqual(index);
        expect(read(root).toString()).toBe('dirty');
        expect(git('show-ref', '--head')).toBe(refs);
        expect(git('symbolic-ref', 'HEAD')).toBe('refs/heads/main');
        expect(git('show', '-s', '--format=%P', snapshot)).toBe(sha);
        expect(git('--no-replace-objects', 'diff', '-z', '--name-only', sha, snapshot).split('\0')).toEqual([root, plugin, library, '']);
        expect(git('ls-tree', snapshot, plugin)).toMatch(/^100755 blob /);
        for (const path of [root, plugin, library]) {
            expect(execFileSync('git', ['cat-file', 'blob', `${snapshot}:${path}`], { cwd })).toEqual(Buffer.from(manifest(target)));
        }
    });

    test('воспроизводит один SHA в независимых репозиториях без подписи и без зависимости от локальных настроек', () => {
        const first = fixture();
        const next = fixture();
        const sha = first.parent();
        expect(next.parent()).toBe(sha);
        next.git('config', 'commit.gpgSign', 'true');
        next.git('config', 'i18n.commitEncoding', 'ISO-8859-1');
        next.git('config', 'user.name', 'Another user');
        next.git('config', 'core.splitIndex', 'true');
        const snapshot = releaseSnapshot(sha, target, first.cwd);
        expect(releaseSnapshot(sha, target, next.cwd)).toBe(snapshot);
        expect(readdirSync(join(next.cwd, '.git')).filter(name => /^(?:sharedindex\.|release-)/.test(name))).toEqual([]);
        const raw = first.git('cat-file', 'commit', snapshot);
        expect(raw).toMatch(/^author .* 1710000000 \+0000$/m);
        expect(raw).toMatch(/^committer .* 1710000000 \+0000$/m);
        expect(raw).not.toContain('gpgsig');
    });

    test('создаёт отдельный коммит даже при совпадении версии с рабочей', () => {
        const { cwd, git, parent } = fixture();
        const sha = parent();
        const snapshot = releaseSnapshot(sha, base, cwd);
        expect(git('show', '-s', '--format=%P', snapshot)).toBe(sha);
        expect(git('rev-parse', `${snapshot}^{tree}`)).toBe(git('rev-parse', `${sha}^{tree}`));
    });

    test('CLI отказывает при локальных правках, лишних пакетах и другом HEAD', () => {
        const { cwd, git, add, commit, parent, run, read } = fixture();
        const sha = parent();
        git('checkout-index', '-a');
        const snapshot = releaseSnapshot(sha, target, cwd);
        writeFileSync(join(cwd, 'README.md'), 'local');
        expect(run(sha, target, snapshot).status).not.toBe(0);
        expect(read('README.md').toString()).toBe('local');
        add('README.md', 'local');
        git('update-ref', 'refs/heads/main', commit());
        expect(run(sha, target, snapshot).status).not.toBe(0);
        git('update-ref', 'refs/heads/main', sha);
        add('README.md', 'no changes');
        writeFileSync(join(cwd, 'README.md'), 'no changes');
        mkdirSync(join(cwd, 'packages/extra'));
        writeFileSync(join(cwd, 'packages/extra/package.json'), manifest(base));
        expect(run(sha, target, snapshot).status).not.toBe(0);
        expect(git('symbolic-ref', 'HEAD')).toBe('refs/heads/main');
    });

    test('CLI переключает только проверенный снимок и не запускает хуки', () => {
        const { cwd, git, parent, run, read } = fixture();
        const sha = parent();
        git('checkout-index', '-a');
        const refs = git('show-ref');
        mkdirSync(join(cwd, '.git/hooks'));
        for (const name of ['post-index-change', 'post-checkout']) {
            writeFileSync(join(cwd, '.git/hooks', name), '#!/bin/sh\necho hook >> ran-hook\n', { mode: 0o755 });
        }
        const snapshot = releaseSnapshot(sha, target, cwd);
        expect(run(sha, target).status).not.toBe(0);
        expect(run(sha, target, sha).status).not.toBe(0);
        expect(git('symbolic-ref', 'HEAD')).toBe('refs/heads/main');
        expect(read(root).toString()).toBe(manifest(base));
        const result = run(sha, target, snapshot);
        expect(result.status, result.stderr.toString()).toBe(0);
        expect(git('rev-parse', 'HEAD')).toBe(snapshot);
        expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
        expect(git('show-ref')).toBe(refs);
        expect(read(plugin).toString()).toBe(manifest(target));
        expect(existsSync(join(cwd, 'ran-hook'))).toBe(false);
    });
});
