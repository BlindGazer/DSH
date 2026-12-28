import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, readdirSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Header } from 'tar';
import { describe, expect, test } from 'vitest';
import { checkedArchives, checkedSourceArchives } from './release-archives.ts';
import { createTemporary } from './temporary.ts';

const preview = '1.0.0-test-feature.1';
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

function plugin(name: string, dsh: string, target?: string) {
    const main = name === 'dsh-logger' ? './lib/plugin.js' : './lib/index.js';
    const patch = './cordis.patch.yml';
    const manifest = {
        name: `@kalex/${name}`,
        version: '0.9.0',
        main,
        engines: { dsh },
        dsh: { bundle: { patch }, client: { platform: 'web' } },
        exports: { '.': main, './client': './lib/client.js', [patch]: patch }
    };
    const bytes = gzipSync(
        tar(
            entry('package/package.json', JSON.stringify({ ...manifest, version: preview })),
            entry(`package/${main.slice(2)}`, 'throw new Error("не исполнять");'),
            entry('package/lib/client.js', 'export {};'),
            entry('package/cordis.patch.yml', `- insert:\n    - id: ${name}\n      name: '${target ?? main}'`)
        )
    );
    return { manifest, bytes };
}

describe('Требование DSH из проверенного коммита', () => {
    test.each(['>=0.3.0-rc.5', '>=0.4.0-rc.1'])('сверяет минимум %s с коммитом, допускает изменение версии пакета', async dsh => {
        using run = createTemporary('tests');
        const cwd = run.path;
        const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
        git('init', '-q', '--template=', '-b', 'main');
        const name = 'dsh-workspace-manager';
        const source = join(cwd, 'packages', name);
        const dir = join(cwd, 'archives');
        mkdirSync(source, { recursive: true });
        mkdirSync(dir);
        const { manifest, bytes } = plugin(name, dsh);
        writeFileSync(join(source, 'package.json'), JSON.stringify(manifest));
        git('add', 'packages');
        const sha = git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit-tree', git('write-tree'), '-m', 'test');
        const other = plugin(name, '>=0.2.2-rc.5');
        writeFileSync(join(source, 'package.json'), JSON.stringify(other.manifest));
        const file = `${name}.tgz`;
        writeFileSync(join(dir, file), bytes);
        const checked = await checkedSourceArchives(dir, preview, sha, cwd);
        expect(checked.get(file)).toEqual(bytes);
        await expect(checkedSourceArchives(checked, preview, sha, cwd)).resolves.toEqual(checked);
        await expect(checkedSourceArchives(new Map([[file, other.bytes]]), preview, sha, cwd)).rejects.toThrow('исходного коммита');
        await expect(checkedSourceArchives(new Map(), preview, sha, cwd)).rejects.toThrow('число архивов');
        await expect(checkedSourceArchives(dir, preview, 'HEAD', cwd)).rejects.toThrow('полный SHA');
    });

    test('не допускает разные минимумы плагинов даже при верном формате каждого', async () => {
        const first = 'dsh-workspace-manager';
        const second = 'dsh-proxy-provider';
        const files = new Map([
            [`${first}.tgz`, plugin(first, '>=0.3.0-rc.5').bytes],
            [`${second}.tgz`, plugin(second, '>=0.4.0-rc.1').bytes]
        ]);
        await expect(checkedArchives(files, preview, [first, second])).rejects.toThrow('разные минимальные версии');
    });
});

describe('Проверка полученных архивов выпуска', () => {
    test.each([preview, '1.0.0'])('возвращает исходные байты %s без извлечения, импорта и повторного чтения', async version => {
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

    test('отклоняет подмену имени, стабильную версию и другую ветку при том же имени файла', async () => {
        await expect(inspect(gzipSync(tar(...library(logger))))).rejects.toThrow(/name/);
        for (const version of ['1.0.0', '1.0.0-other-feature']) {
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
        const name = 'dsh-logger';
        const file = `${name}.tgz`;
        const check = (target: string) => checkedArchives(new Map([[file, plugin(name, '>=0.3.0-rc.5', target).bytes]]), preview, [name]);
        expect((await check('@kalex/dsh-logger')).has(file)).toBe(true);
        await expect(check('./lib/client.js')).rejects.toThrow('invalid Cordis entry');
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
