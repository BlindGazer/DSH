import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { stableVersion } from './release-version.ts';
import { checkManifests, parseManifest, replaceVersion } from './version-sync.ts';

const sha = /^[a-f0-9]{40}$/;

function localGit(cwd: string) {
    // Не наследуем чужой индекс, репозиторий и переменные автора. В частичном клоне не запрашиваем отсутствующие объекты.
    const env: NodeJS.ProcessEnv = {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: ''
    };
    const options = [
        '--no-replace-objects',
        '--no-optional-locks',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.splitIndex=false'
    ];
    function git(args: string[], input?: string) {
        const bytes = execFileSync('git', [...options, ...args], { cwd, env, input, stdio: 'pipe', maxBuffer: 16 * 1024 * 1024 });
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    }
    return { git, env };
}

function manifests(parent: string, git: ReturnType<typeof localGit>['git']) {
    const entries = git(['ls-tree', '--full-tree', '-rzt', parent, '--', 'package.json', 'packages']);
    const files = [];
    for (const row of entries.split('\0')) {
        if (!row) continue;
        const tab = row.indexOf('\t');
        const path = row.slice(tab + 1);
        const [mode, type, blob] = row.slice(0, tab).split(' ');
        if (/^packages(?:\/[^/]+)?$/.test(path) && (mode === '120000' || mode === '160000')) {
            throw new Error(`${path}: ссылка вместо каталога пакетов`);
        }
        if (!/^(?:packages\/[^/]+\/)?package\.json$/.test(path)) continue;
        if ((mode !== '100644' && mode !== '100755') || type !== 'blob' || !blob) {
            throw new Error(`${path}: нужен обычный файл Git`);
        }
        let source: string;
        try {
            source = git(['cat-file', 'blob', blob]);
        } catch (cause) {
            throw new Error(`${path}: не удалось прочитать манифест UTF-8 из Git`, { cause });
        }
        files.push({ ...parseManifest(path, source), mode });
    }
    const root = files.find(file => file.path === 'package.json');
    if (!root) throw new Error('Отсутствует корневой package.json');
    checkManifests(
        root,
        files.filter(file => file !== root)
    );
    return files;
}

export function releaseSnapshot(parent: string, version: string, cwd = process.cwd()): string {
    if (!stableVersion.test(version)) throw new Error('Для снимка нужна стабильная версия');
    const { git, env } = localGit(cwd);
    if (!sha.test(parent) || git(['cat-file', '-t', parent]).trim() !== 'commit') throw new Error('Нужен точный SHA коммита слияния');
    const files = manifests(parent, git);
    const timestamp = git(['show', '--no-show-signature', '-s', '--format=%ct', parent]).trim();
    if (!/^\d+$/.test(timestamp)) throw new Error('Нет даты коммита слияния');
    const temporary = mkdtempSync(join(git(['rev-parse', '--absolute-git-dir']).trim(), 'release-'));
    try {
        env.GIT_INDEX_FILE = join(temporary, 'index');
        git(['read-tree', parent]);
        const changes = files.map(file => {
            const blob = git(['hash-object', '-w', '--stdin'], replaceVersion(file, version)).trim();
            return `${file.mode} ${blob}\t${file.path}\0`;
        });
        git(['update-index', '-z', '--index-info'], changes.join(''));
        const tree = git(['write-tree']).trim();
        // Повторная сборка и публикация должны получить один и тот же коммит даже в разных часовых поясах.
        for (const role of ['AUTHOR', 'COMMITTER']) {
            env[`GIT_${role}_NAME`] = 'DSH Release';
            env[`GIT_${role}_EMAIL`] = 'release@example.invalid';
            env[`GIT_${role}_DATE`] = `${timestamp} +0000`;
        }
        const commit = ['commit-tree', tree, '-p', parent, '--no-gpg-sign', '-m', `Release ${version}`];
        return git(['-c', 'i18n.commitEncoding=UTF-8', ...commit]).trim();
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    const [parent, version, expected] = process.argv.slice(2);
    if (process.argv.length !== 5 || !parent || !version || !expected || !sha.test(expected)) {
        throw new Error('Usage: node scripts/release-snapshot.ts PARENT VERSION EXPECTED_SHA');
    }
    const snapshot = releaseSnapshot(parent, version);
    if (snapshot !== expected) throw new Error(`Снимок ${snapshot} не совпадает с ожидаемым ${expected}`);
    const { git } = localGit(process.cwd());
    if (git(['rev-parse', 'HEAD']).trim() !== parent || git(['status', '--porcelain', '--untracked-files=normal'])) {
        throw new Error('Для сборки нужен чистый checkout коммита слияния');
    }
    git(['checkout', '--detach', '--no-recurse-submodules', snapshot, '--']);
}
