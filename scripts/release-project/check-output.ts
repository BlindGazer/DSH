import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { getReleaseViolation, isReleaseText } from './files.ts';

// Передаём весь lib, включая скрытые модули. Запрещённые файлы не фильтруем молча: сборку нельзя передавать.
export function checkOutput(root: string) {
    const packages = join(root, 'packages');
    if (!lstatSync(packages).isDirectory()) throw new Error('Ожидается каталог пакетов без ссылок');
    for (const entry of readdirSync(packages, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error('Ссылка вместо пакета');
        if (!entry.isDirectory()) continue;
        const dir = join(packages, entry.name);
        const lib = join(dir, 'lib');
        const info = lstatSync(lib, { throwIfNoEntry: false });
        if (!info && !entry.name.startsWith('dsh-')) continue;
        if (!info?.isDirectory()) throw new Error(`Ожидается каталог сборки без ссылок: ${JSON.stringify(entry.name)}/lib`);
        for (const output of readdirSync(lib, { recursive: true, withFileTypes: true })) {
            if (output.isDirectory()) continue;
            if (!output.isFile()) throw new Error('Передавать можно только обычные файлы сборки');
            const file = join(output.parentPath, output.name);
            const path = relative(dir, file).replaceAll('\\', '/');
            const violation = getReleaseViolation(entry.name, path, isReleaseText(path) ? readFileSync(file, 'utf8') : '');
            if (violation) throw new Error(`Нельзя передать ${JSON.stringify([entry.name, path])}: ${violation}`);
        }
    }
}

if (import.meta.main) checkOutput(process.cwd());
