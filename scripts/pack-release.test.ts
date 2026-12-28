import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { list } from 'tar';
import { expect, test } from 'vitest';
import { packRelease } from './pack-release.ts';
import { checkedSourceArchives } from './release-archives.ts';
import { createTemporary } from './temporary.ts';

const name = 'dsh-core';
const version = '1.0.0';
const source = `packages/${name}`;
const main = './lib/index.js';
const types = './lib/index.d.ts';
const files = ['lib', 'docs', 'assets', 'locale'];

function fixture(cwd: string) {
    const build = join(cwd, 'build');
    const output = join(cwd, 'archives');
    mkdirSync(output);
    function write(path: string, data: string) {
        const dest = join(cwd, path);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, data);
    }
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    function commit() {
        return git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit-tree', git('write-tree'), '-m', 'test');
    }
    git('init', '-q', '--template=', '-b', 'main');
    const manifest = {
        name: `@kalex/${name}`,
        version,
        main,
        types,
        exports: { '.': { default: main, types } },
        files,
        scripts: { prepack: 'exit 1', prepare: 'exit 1', postpack: 'exit 1' }
    };
    write('package.json', JSON.stringify({ version }));
    write(`${source}/package.json`, JSON.stringify(manifest));
    write(`${source}/.npmrc`, 'ignore-scripts=false');
    write(`${source}/lib/index.js`, 'throw Error("Нельзя брать сборку из Git")');
    for (const path of ['docs/Guide.md', 'assets/logo.svg', 'locale/ru.json', 'README.md', 'LICENSE']) write(`${source}/${path}`, path);
    write(`build/${name}/lib/index.js`, 'throw Error("Не исполнять")');
    write(`build/${name}/lib/index.d.ts`, 'export {};');
    write(`build/${name}/lib/.hidden/chunk.js`, 'export {};');
    git('add', '-f', 'package.json', source);
    return { build, output, git, write, commit, manifest, sha: commit() };
}

test.each([version, `${version}-test-feature.1`])('упаковывает %s из Git и одной сборки, не меняя исходники', async target => {
    using run = createTemporary('tests');
    const { build, output, write, sha } = fixture(run.path);
    write(`${source}/package.json`, 'не доверять рабочему дереву');
    await packRelease(sha, target, build, output, run.path);
    expect(readFileSync(join(run.path, `${source}/package.json`), 'utf8')).toBe('не доверять рабочему дереву');
    expect(readFileSync(join(run.path, 'package.json'), 'utf8')).toBe(JSON.stringify({ version }));
    const archives = await checkedSourceArchives(output, target, sha, run.path);
    expect(archives.size).toBe(1);
    const tar = gunzipSync(readFileSync(join(output, `${name}.tgz`)));
    expect(tar.includes('throw Error("Не исполнять")')).toBe(true);
    expect(tar.includes('Нельзя брать сборку из Git')).toBe(false);
    const paths: string[] = [];
    await list({
        file: join(output, `${name}.tgz`),
        onReadEntry(entry) {
            paths.push(entry.path);
        }
    });
    expect(paths.toSorted()).toEqual([
        'package/LICENSE',
        'package/README.md',
        'package/assets/logo.svg',
        'package/docs/Guide.md',
        'package/lib/.hidden/chunk.js',
        'package/lib/index.d.ts',
        'package/lib/index.js',
        'package/locale/ru.json',
        'package/package.json'
    ]);
});

test('отклоняет подмену версии и рассогласование манифестов до записи архивов', async () => {
    using run = createTemporary('tests');
    const { sha, build, output, write, git, commit } = fixture(run.path);
    for (const target of ['1.0.1', '1.0.1-test', `0${version}`, `${version}-`]) {
        await expect(packRelease(sha, target, build, output, run.path)).rejects.toThrow(/Версия/);
    }
    write('package.json', JSON.stringify({ version: '2.0.0' }));
    git('add', 'package.json');
    await expect(packRelease(commit(), version, build, output, run.path)).rejects.toThrow(/expected 2.0.0/);
    expect(readdirSync(output)).toEqual([]);
});

test('не переносит ссылки и посторонние пути из коммита', async () => {
    using run = createTemporary('tests');
    const { manifest, build, output, write, git, commit } = fixture(run.path);
    const path = `${source}/docs/Guide.md`;
    const blob = git('rev-parse', `:${path}`);
    git('update-index', '--cacheinfo', `120000,${blob},${path}`);
    await expect(packRelease(commit(), version, build, output, run.path)).rejects.toThrow(/обычный файл Git/);
    write(`${source}/package.json`, JSON.stringify({ ...manifest, files: ['lib', '../../scripts'] }));
    git('add', `${source}/package.json`);
    await expect(packRelease(commit(), version, build, output, run.path)).rejects.toThrow(/список файлов/);
    expect(readdirSync(output)).toEqual([]);
});

test.each(['.env', 'app.js.map', 'node_modules/data.js', 'extra.js'])('не принимает опасную сборку: %s', async path => {
    using run = createTemporary('tests');
    const { build, output, write, sha } = fixture(run.path);
    if (path === 'extra.js') linkSync(join(run.path, 'package.json'), join(build, name, 'lib', path));
    else write(`build/${name}/lib/${path}`, '/* не публиковать */');
    await expect(packRelease(sha, version, build, output, run.path)).rejects.toThrow(/недопустимый/);
    expect(readdirSync(output)).toEqual([]);
});

test('проверяет весь набор сборок и содержимое архивов до записи результата', async () => {
    using run = createTemporary('tests');
    const { build, output, write, sha } = fixture(run.path);
    write(`build/${name}/lib/inline.js`, '//# sourceMappingURL=data:application/json;base64,abc');
    await expect(packRelease(sha, version, build, output, run.path)).rejects.toThrow(/embedded source map/);
    write(`build/${name}/package.json`, '{}');
    await expect(packRelease(sha, version, build, output, run.path)).rejects.toThrow(/только каталог lib/);
    write('build/dsh-extra/lib/main.js', 'export {};');
    await expect(packRelease(sha, version, build, output, run.path)).rejects.toThrow(/Набор сборок/);
    expect(readdirSync(output)).toEqual([]);
});
