import { execFileSync } from 'node:child_process';
import type { ReleaseManifest } from './release-content-policy.ts';

// Читаем объекты проверенного коммита, а не рабочую копию или исполняемые файлы PR.
export function sourceManifests(sha: string, cwd: string) {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Для сверки манифестов нужен полный SHA коммита');
    const decoder = new TextDecoder('utf8', { fatal: true });
    const git = (...args: string[]) => decoder.decode(execFileSync('git', ['--no-replace-objects', ...args], { cwd }));
    const manifests = new Map<string, ReleaseManifest>();
    for (const row of git('ls-tree', '-z', `${sha}:packages`).split('\0')) {
        if (!row) continue;
        const name = row.slice(row.indexOf('\t') + 1);
        if (!row.startsWith('040000 tree ') && !name.startsWith('dsh-')) continue;
        if (!row.startsWith('040000 tree ') || !/^dsh-[a-z0-9-]+$/.test(name)) throw new Error('Неверный каталог пакета');
        const file = git('ls-tree', `${sha}:packages/${name}`, 'package.json');
        const blob = /^100(?:644|755) blob ([0-9a-f]{40})\tpackage\.json\n$/.exec(file)?.[1];
        if (!blob) throw new Error(`${name}: нужен обычный файл package.json`);
        const manifest: ReleaseManifest = JSON.parse(git('cat-file', 'blob', blob));
        if (typeof manifest.version !== 'string' || !manifest.version) throw new Error(`${name}: нет версии пакета`);
        manifests.set(name, manifest);
    }
    return manifests;
}
