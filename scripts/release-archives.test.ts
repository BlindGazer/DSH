import { linkSync, mkdirSync, readdirSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Header } from 'tar';
import { describe, expect, test } from 'vitest';
import { checkedArchives } from './release-archives.ts';
import { createTemporary } from './temporary.ts';

const preview = '1.1.3-pr.8.42.1';
const core = 'dsh-core';
const logger = 'dsh-logger-core';
const asset = `${core}.tgz`;

function entry(path: string, text = '', type: Header['type'] = 'File') {
    const size = Buffer.byteLength(text);
    const buffer = Buffer.alloc(512 + Math.ceil(size / 512) * 512);
    const linkpath = type === 'Link' || type === 'SymbolicLink' ? 'package/lib/index.js' : '';
    new Header({ path, size, type, linkpath }).encode(buffer);
    buffer.write(text, 512);
    return buffer;
}

function library(name = core, version = preview) {
    const main = './lib/index.js';
    const types = './lib/index.d.ts';
    const manifest = { name: `@kalex/${name}`, version, main, types, exports: { '.': { types, default: main } } };
    return [
        entry('package/package.json', JSON.stringify(manifest)),
        entry('package/lib/index.js', 'throw new Error("Do not import");'),
        entry('package/lib/index.d.ts', 'export {};')
    ];
}

function tar(...entries: Buffer[]) {
    return Buffer.concat([...entries, Buffer.alloc(1024)]);
}

async function inspect(bytes: Buffer) {
    using run = createTemporary('tests');
    writeFileSync(join(run.path, asset), bytes);
    return await checkedArchives(run.path, preview, [core]);
}

describe('Проверка полученных архивов выпуска', () => {
    test.each([preview, '1.1.3'])('возвращает исходные байты %s без извлечения, импорта и повторного чтения', async version => {
        using run = createTemporary('tests');
        const archives = new Map<string, Buffer>();
        for (const name of [logger, core]) {
            const bytes = gzipSync(tar(...library(name, version)));
            writeFileSync(join(run.path, `${name}.tgz`), bytes);
            archives.set(`${name}.tgz`, bytes);
        }
        const checked = await checkedArchives(run.path, version, [logger, core]);
        expect(readdirSync(run.path).toSorted()).toEqual([...archives.keys()].toSorted());
        writeFileSync(join(run.path, asset), 'replaced');
        expect(checked).toEqual(archives);
    });

    test('требует точный непустой набор имён без повторов и скрытых файлов', async () => {
        using run = createTemporary('tests');
        await expect(checkedArchives(run.path, preview, [])).rejects.toThrow();
        writeFileSync(join(run.path, asset), gzipSync(tar(...library())));
        await expect(checkedArchives(run.path, preview, [core, logger])).rejects.toThrow();
        await expect(checkedArchives(run.path, preview, [core, core])).rejects.toThrow();
        writeFileSync(join(run.path, '.extra'), '');
        await expect(checkedArchives(run.path, preview, [core])).rejects.toThrow();
    });

    test('отклоняет каталог и жёсткую ссылку вместо архива', async () => {
        using run = createTemporary('tests');
        const dir = join(run.path, 'archives');
        mkdirSync(dir);
        mkdirSync(join(dir, asset));
        await expect(checkedArchives(dir, preview, [core])).rejects.toThrow();
        const original = join(run.path, 'original');
        writeFileSync(original, gzipSync(tar(...library(logger))));
        const linked = join(run.path, 'linked');
        mkdirSync(linked);
        linkSync(original, join(linked, `${logger}.tgz`));
        await expect(checkedArchives(linked, preview, [logger])).rejects.toThrow();
    });

    test('отклоняет подмену имени, стабильную версию и другую попытку при том же имени файла', async () => {
        await expect(inspect(gzipSync(tar(...library(logger))))).rejects.toThrow(/name/);
        for (const version of ['1.1.3', '1.1.3-pr.8.42.2']) {
            await expect(inspect(gzipSync(tar(...library(core, version))))).rejects.toThrow(/верси/);
        }
    });

    test('проверяет политику на содержимом и наборе файлов самого архива', async () => {
        await expect(inspect(gzipSync(tar(...library().slice(0, 2))))).rejects.toThrow('missing lib/index.d.ts');
        await expect(inspect(gzipSync(tar(...library(), entry('package/src/main.ts'))))).rejects.toThrow('unexpected file');
        const script = entry('package/lib/chunk.js', '//# sourceMappingURL=debug.map');
        await expect(inspect(gzipSync(tar(...library(), script)))).rejects.toThrow('embedded source map');
    });

    test('сохраняет скрытый модуль из lib, но отклоняет его карту', async () => {
        const module = entry('package/lib/.client.js', 'export {};');
        const bytes = gzipSync(tar(...library(), module));
        expect((await inspect(bytes)).get(asset)).toEqual(bytes);
        const map = entry('package/lib/.client.js.map');
        await expect(inspect(gzipSync(tar(...library(), module, map)))).rejects.toThrow('source map');
    });

    test('проверяет фактическую точку входа Cordis у плагина', async () => {
        using run = createTemporary('tests');
        const main = './lib/plugin.js';
        const patch = './cordis.patch.yml';
        const manifest = {
            name: '@kalex/dsh-logger',
            version: preview,
            engines: { dsh: '>=0.3.0-rc.5' },
            dsh: { bundle: { patch }, client: { platform: 'web' } },
            main,
            exports: { '.': main, './client': './lib/client.js', [patch]: patch }
        };
        const plugin = (name: string) => {
            const raw = tar(
                entry('package/package.json', JSON.stringify(manifest)),
                entry('package/lib/plugin.js'),
                entry('package/lib/client.js'),
                entry('package/cordis.patch.yml', `- insert:\n    - id: dsh-logger\n      name: '${name}'`)
            );
            writeFileSync(join(run.path, 'dsh-logger.tgz'), gzipSync(raw));
            return checkedArchives(run.path, preview, ['dsh-logger']);
        };
        expect((await plugin(manifest.name)).has('dsh-logger.tgz')).toBe(true);
        await expect(plugin('./lib/client.js')).rejects.toThrow('invalid Cordis entry');
    });

    test.each([
        'other/lib/script.js',
        '/package/lib/script.js',
        'package/lib/../script.js',
        'package/lib/./script.js',
        'package/lib//script.js',
        'package/lib/..\\script.js',
        'package/lib/file:stream.js',
        'package/lib/aux.js',
        'package/lib/dir./script.js',
        'package/lib/index.js',
        'package/lib/INDEX.js',
        'package/lib/index.js/script.js'
    ])('отклоняет недопустимый или повторный путь: %s', async path => {
        await expect(inspect(gzipSync(tar(...library(), entry(path))))).rejects.toThrow();
    });

    test.each(['Link', 'SymbolicLink', 'Directory', 'FIFO', 'ExtendedHeader'] as const)('отклоняет запись %s', async type => {
        await expect(inspect(gzipSync(tar(...library(), entry('package/lib/file.js', '', type))))).rejects.toThrow();
    });

    test('отклоняет испорченный заголовок, неполный архив и записи за концом tar', async () => {
        const raw = tar(...library());
        const damaged = Buffer.from(raw);
        damaged[100] = 1;
        await expect(inspect(raw)).rejects.toThrow();
        await expect(inspect(gzipSync(damaged))).rejects.toThrow();
        await expect(inspect(gzipSync(raw.subarray(0, -512)))).rejects.toThrow();
        await expect(inspect(gzipSync(Buffer.concat([raw, raw])))).rejects.toThrow();
    });

    test('ограничивает число записей, размеры архива и распакованных данных', async () => {
        using run = createTemporary('tests');
        const file = join(run.path, asset);
        writeFileSync(file, gzipSync(tar(...library())));
        truncateSync(file, 16 * 1024 * 1024 + 1);
        await expect(checkedArchives(run.path, preview, [core])).rejects.toThrow(/размер/);
        const files = Array.from({ length: 4096 }, (_, i) => entry(`package/lib/${i}.js`));
        await expect(inspect(gzipSync(tar(...library(), ...files)))).rejects.toThrow(/запис/);
        const large = Buffer.concat([tar(...library()), Buffer.alloc(32 * 1024 * 1024)]);
        await expect(inspect(gzipSync(large, { level: 1 }))).rejects.toThrow();
    });
});
