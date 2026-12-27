import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { create } from 'tar';
import { checkedArchives, validPart } from './release-archives.ts';
import { getReleaseViolation, type ReleaseManifest } from './release-content-policy.ts';
import { sourceManifests, sourceVersion } from './release-manifests.ts';
import { runStep } from './release-summary.ts';
import { previewPattern } from './release-version.ts';
import { createTemporary, localDirectory, repository } from './temporary.ts';
import { syncVersions } from './version-sync.ts';

const metadata = /^(?:package\.json|README\.md|LICEN[CS]E(?:\.md)?)$/i;
const allowed = /^(?:lib|docs|locale|assets|icon\.svg|cordis\.patch\.yml)$/;
const service = /^(?:node_modules|\.git|\.github|\.cache|\.temp|\.pnpm|\.vscode)$/i;
const limit = 32 * 1024 * 1024;

interface PackManifest extends ReleaseManifest {
    readonly files?: readonly string[];
}

function packageFiles(cwd: string, sha: string, name: string, build: string, target: string, manifest: PackManifest) {
    const { files } = manifest;
    if (
        !Array.isArray(files) ||
        !files.includes('lib') ||
        files.some(key => typeof key !== 'string' || (!allowed.test(key) && !metadata.test(key)))
    )
        throw new Error(`${name}: неверный список файлов пакета`);
    const paths: string[] = [];
    let size = 0;
    function add(path: string, bytes: Buffer) {
        size += bytes.length;
        if (size > limit || paths.length >= 4096) throw new Error(`${name}: превышен размер или число файлов`);
        if (path.split('/').some(part => !validPart(part) || service.test(part)) || getReleaseViolation(name, path))
            throw new Error(`${name}: недопустимый путь ${JSON.stringify(path)}`);
        const dest = join(target, path);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, bytes, { flag: 'wx' });
        paths.push(path);
    }
    // Объекты Git читаем без checkout, фильтров и применения конфигурации из ветки.
    const git = (...args: string[]) => execFileSync('git', ['--no-replace-objects', ...args], { cwd, maxBuffer: limit });
    const listing = new TextDecoder('utf-8', { fatal: true }).decode(git('ls-tree', '-rz', `${sha}:packages/${name}`));
    for (const row of listing.split('\0')) {
        if (!row) continue;
        const tab = row.indexOf('\t');
        const path = row.slice(tab + 1);
        const [first = ''] = path.split('/');
        if (first === 'lib' || (!metadata.test(path) && !files.includes(first))) continue;
        const oid = /^100(?:644|755) blob ([0-9a-f]{40})$/.exec(row.slice(0, tab))?.[1];
        if (!oid) throw new Error(`${name}: ожидается обычный файл Git`);
        add(path, git('cat-file', 'blob', oid));
    }
    function copyBuild(path: string) {
        const source = join(build, name, path);
        const info = lstatSync(source);
        if (info.isDirectory()) {
            for (const child of readdirSync(source)) {
                if (!validPart(child) || service.test(child)) throw new Error(`${name}: недопустимый путь в сборке`);
                copyBuild(`${path}/${child}`);
            }
        } else {
            if (!info.isFile() || info.nlink !== 1 || info.size > limit - size) throw new Error(`${name}: недопустимый файл сборки`);
            add(path, readFileSync(source));
        }
    }
    const entries = readdirSync(join(build, name), { withFileTypes: true });
    if (entries.length !== 1 || entries[0]?.name !== 'lib' || !entries[0].isDirectory())
        throw new Error(`${name}: ожидается только каталог lib`);
    copyBuild('lib');
    return paths.toSorted();
}

export async function packRelease(sha: string, version: string, build: string, output: string, cwd = repository) {
    const base = sourceVersion(sha, cwd);
    const preview = previewPattern.test(version);
    if ((preview ? version.split('-')[0] : version) !== base) throw new Error('Версия упаковки не соответствует исходникам');
    const manifests = sourceManifests(sha, cwd);
    if (!lstatSync(build).isDirectory()) throw new Error('Ожидается каталог сборки без ссылок');
    const entries = readdirSync(build, { withFileTypes: true });
    if (entries.length !== manifests.size || entries.some(entry => !entry.isDirectory() || !manifests.has(entry.name)))
        throw new Error('Набор сборок не соответствует пакетам коммита');
    using run = createTemporary(process.env.VITEST ? 'tests' : 'scripts');
    const archives = join(run.path, 'archives');
    mkdirSync(archives);
    writeFileSync(join(run.path, 'package.json'), JSON.stringify({ version: base }));
    const inputs = new Map<string, string[]>();
    for (const [name, manifest] of manifests) {
        const target = join(run.path, 'packages', name);
        inputs.set(name, packageFiles(cwd, sha, name, build, target, manifest));
    }
    syncVersions(run.path, [preview ? '--preview' : '--stable', version]);
    // Не запускаем npm в недоверенном проекте: упаковываем только перечисленные обычные файлы в формате npm.
    for (const [name, paths] of inputs) {
        const file = join(archives, `${name}.tgz`);
        const dir = join(run.path, 'packages', name);
        await create({ file, cwd: dir, prefix: 'package', gzip: true, portable: true, mtime: new Date(0) }, paths);
    }
    const checked = await checkedArchives(archives, version, [...manifests.keys()], manifests);
    if (!lstatSync(output).isDirectory() || readdirSync(output).length) throw new Error('Нужен пустой каталог для проверенных архивов');
    for (const [name, bytes] of checked) writeFileSync(join(output, name), bytes, { flag: 'wx' });
}

async function main() {
    const [sha, version, build] = process.argv.slice(2);
    if (!sha || !version || !build) throw new Error('Использование: node scripts/pack-release.ts SHA VERSION BUILD');
    await packRelease(sha, version, build, localDirectory('artifacts', 'release'));
}

if (import.meta.main) await runStep(main, 'Архивы не подготовлены. Публикация пропущена.');
