import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const commit = /^[0-9a-f]{40}$/;
const light = /^(?:docs|agents|openspec|scripts|packages\/[^/]+\/scripts|\.github\/workflows)\/|\.[mM][dD]$/;
const releaseTools =
    /^(?:\.github\/workflows\/|scripts\/(?:github-release|pack-release|pr-|prepare-preview|preview-|release-|stable|verify-release-content|version-sync|temporary))/;

export function classifyPaths(data: Buffer) {
    const names = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data).split('\0');
    if (names.pop() !== '' || names.some(name => !name)) throw new Error('Неполный список изменений PR');
    const project = names.some(name => !light.test(name));
    const tooling = names.some(name => releaseTools.test(name));
    const reason = project
        ? 'Изменён проект: нужны полные проверки и сборка.'
        : 'Нет изменений проекта: для документации и скриптов тесты, сборка и упаковка не нужны.';
    return { project, tooling, reason };
}

export function selectChanges(base: string, head: string, cwd = process.cwd()) {
    if (!commit.test(base) || !commit.test(head)) throw new Error('Нужны полные SHA базы и вершины PR');
    const git = (...args: string[]) => execFileSync('git', ['--no-replace-objects', ...args], { cwd, maxBuffer: 64 * 1024 * 1024 });
    if (git('rev-parse', '--is-shallow-repository').toString().trim() !== 'false') throw new Error('Нужна полная история PR');
    const ancestor = git('merge-base', '--all', base, head).toString().trim();
    if (!commit.test(ancestor)) throw new Error('Не подтверждена единственная общая база PR');
    return classifyPaths(
        git('diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', ancestor, head, '--')
    );
}

if (import.meta.main) {
    const { BASE_SHA, HEAD_SHA, GITHUB_OUTPUT } = process.env;
    if (!GITHUB_OUTPUT) throw new Error('Нет выходных данных GitHub Actions');
    try {
        const { project, tooling, reason } = selectChanges(BASE_SHA ?? '', HEAD_SHA ?? '');
        console.log(reason);
        appendFileSync(GITHUB_OUTPUT, `project=${project}\ntooling=${tooling}\n`);
    } catch (error) {
        // Сбой отбора виден в результате проверки, но не освобождает проект от сборки.
        appendFileSync(GITHUB_OUTPUT, 'project=true\ntooling=true\n');
        throw error;
    }
}
