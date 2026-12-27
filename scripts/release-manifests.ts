import { execFileSync } from 'node:child_process';
import type { ReleaseManifest } from './release-content-policy.ts';
import { checkManifests, parseManifest } from './version-sync.ts';

// Читаем объекты проверенного коммита, а не рабочую копию или исполняемые файлы PR.
function snapshot(sha: string, cwd: string) {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Для сверки манифестов нужен полный SHA коммита');
    const decoder = new TextDecoder('utf8', { fatal: true });
    const git = (...args: string[]) => decoder.decode(execFileSync('git', ['--no-replace-objects', ...args], { cwd }));
    function read(path: string) {
        const entry = git('ls-tree', '-z', sha, '--', path);
        const blob = /^100(?:644|755) blob ([0-9a-f]{40})\t/.exec(entry)?.[1];
        if (!blob) throw new Error(`${path}: нужен обычный файл`);
        return parseManifest(path, git('cat-file', 'blob', blob));
    }
    const manifests = new Map<string, ReturnType<typeof parseManifest>>();
    for (const row of git('ls-tree', '-z', `${sha}:packages`).split('\0')) {
        if (!row) continue;
        const name = row.slice(row.indexOf('\t') + 1);
        if (!row.startsWith('040000 tree ') && !name.startsWith('dsh-')) continue;
        if (!row.startsWith('040000 tree ') || !/^dsh-[a-z0-9-]+$/.test(name)) throw new Error('Неверный каталог пакета');
        manifests.set(name, read(`packages/${name}/package.json`));
    }
    return { read, manifests };
}

export function sourceVersion(sha: string, cwd: string): string {
    const { read, manifests } = snapshot(sha, cwd);
    const root = read('package.json');
    checkManifests(root, [...manifests.values()]);
    return root.version;
}

export function sourceManifests(sha: string, cwd: string) {
    const packages = new Map<string, ReleaseManifest>();
    for (const [name, manifest] of snapshot(sha, cwd).manifests) {
        if (!manifest.version) throw new Error(`${name}: нет версии пакета`);
        packages.set(name, JSON.parse(manifest.source));
    }
    return packages;
}
