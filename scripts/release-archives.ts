import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { Header } from 'tar';
import { checkArchive, checkPluginMinimum, type ReleaseManifest } from './release-content-policy.ts';
import { sourceManifests } from './release-manifests.ts';

const mib = 1024 * 1024;
const block = 512;
const prefix = 'package/';
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function validPart(part: string) {
    return /^[a-z0-9_.-]+$/i.test(part) && !part.endsWith('.') && !reserved.test(part);
}

async function archiveBytes(dir: string, filename: string) {
    await using file = await open(join(dir, filename), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * mib) throw new Error(`${filename}: недопустимый тип или размер файла`);
    // При изменении файла во время чтения не выходим за проверенный предел.
    const bytes = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead !== stat.size) throw new Error(`${filename}: изменился размер архива`);
    return bytes.subarray(0, bytesRead);
}

// Нужны только обычные файлы npm pack. Читаем заголовки до нормализации путей и обработки PAX или ссылок.
function archiveFiles(name: string, bytes: Buffer) {
    const raw = gunzipSync(bytes, { maxOutputLength: 32 * mib });
    const files = new Map<string, Buffer>();
    const names = new Set<string>();
    let offset = 0;
    while (offset + block <= raw.length) {
        const header = new Header(raw, offset);
        if (header.nullBlock) break;
        if (files.size >= 4096) throw new Error(`${name}: слишком много записей tar`);
        const { path, size } = header;
        if (
            !header.cksumValid ||
            header.type !== 'File' ||
            header.linkpath ||
            size === undefined ||
            raw.toString('latin1', offset + 257, offset + 263) !== 'ustar\0' ||
            !/^[0-7]+[ \0]*$/.test(raw.toString('latin1', offset + 124, offset + 136))
        )
            throw new Error(`${name}: недопустимый заголовок или тип записи tar`);
        if (!path?.startsWith(prefix) || !path.split('/').every(validPart)) throw new Error(`${name}: недопустимый путь в архиве`);
        const relative = path.slice(prefix.length);
        const key = relative.toLowerCase();
        if (names.has(key)) throw new Error(`${name}: повторный путь ${relative}`);
        names.add(key);
        offset += block;
        if (offset + size > raw.length || ((relative === 'package.json' || relative === 'cordis.patch.yml') && size > 65536)) {
            throw new Error(`${name}: недопустимый размер ${relative}`);
        }
        files.set(relative, raw.subarray(offset, offset + size));
        offset += Math.ceil(size / block) * block;
    }
    if (raw.length % block || raw.length - offset < 2 * block || raw.subarray(offset).some(byte => byte !== 0)) {
        throw new Error(`${name}: повреждён конец архива tar`);
    }
    for (const key of names) {
        for (let i = key.indexOf('/'); i !== -1; i = key.indexOf('/', i + 1)) {
            if (names.has(key.slice(0, i))) throw new Error(`${name}: файл вместо каталога в ${key}`);
        }
    }
    return files;
}

export async function checkedSourceArchives(dir: string | ReadonlyMap<string, Buffer>, version: string, sha: string, cwd = process.cwd()) {
    const source = sourceManifests(sha, cwd);
    return checkedArchives(dir, version, [...source.keys()], source);
}

export async function checkedArchives(
    dir: string | ReadonlyMap<string, Buffer>,
    version: string,
    packages: readonly string[],
    source?: ReadonlyMap<string, ReleaseManifest>
): Promise<Map<string, Buffer>> {
    const expected = new Set(packages.map(name => `${name}.tgz`));
    if (!version || !packages.length || packages.length !== expected.size || packages.some(name => !/^dsh-[a-z0-9-]+$/.test(name))) {
        throw new Error('Нужны версия и уникальные имена пакетов выпуска');
    }
    if (typeof dir === 'string') {
        if (!(await lstat(dir)).isDirectory()) throw new Error('Ожидается каталог архивов без ссылок');
        const files = await readdir(dir, { withFileTypes: true });
        if (files.length !== expected.size || files.some(file => !file.isFile() || !expected.has(file.name))) {
            throw new Error('Набор файлов не совпадает с ожидаемыми архивами выпуска');
        }
    } else if (dir.size !== expected.size) {
        throw new Error('Неверное число архивов выпуска');
    }
    const archives = new Map<string, Buffer>();
    const manifests: ReleaseManifest[] = [];
    for (const name of packages) {
        const filename = `${name}.tgz`;
        const bytes = typeof dir === 'string' ? await archiveBytes(dir, filename) : dir.get(filename);
        if (!bytes || bytes.length > 16 * mib) throw new Error(`${filename}: нет файла или превышен размер архива`);
        const contents = archiveFiles(name, bytes);
        const decoder = new TextDecoder('utf-8', { fatal: true });
        const manifest = checkArchive(name, [...contents.keys()], file => decoder.decode(contents.get(file)));
        if (manifest.version !== version) throw new Error(`${filename}: ожидалась версия ${version}`);
        if (source && !isDeepStrictEqual(manifest, { ...source.get(name), version })) {
            throw new Error(`${filename}: манифест отличается от исходного коммита`);
        }
        manifests.push(manifest);
        archives.set(filename, bytes);
    }
    checkPluginMinimum(manifests);
    return archives;
}
