import { describe, expect, test, vi } from 'vitest';
import { cleanupPreview } from './release-tags.ts';

const gh = vi.hoisted(() => ({
    execFileSync: vi.fn<(file: string, args: string[]) => string>(),
    spawnSync: vi.fn<(file: string, args: string[]) => { status: number; stdout: string; stderr: string }>()
}));
vi.mock('node:child_process', () => gh);

const api = 'repos/{owner}/{repo}';
const repository = 'example/repo';
const owner = 'DSH preview PR #1';
const tag = 'versions-support-v2.0.10';
const legacy = `DSH-42-${tag}`;
const release = { id: 1, prerelease: true, body: `<!-- ${owner} -->\r\n\r\nОписание` };

function fakeGithub() {
    const pr = { state: 'closed', branch: 'bugfix/DSH-42-versions-support', source: repository, base: 'main' };
    const refs = new Map([[tag, 'owned']]);
    const releases = new Map([[tag, release]]);
    const writes: string[] = [];
    gh.execFileSync.mockReset().mockImplementation((file, [command, path = '', ...args]) => {
        expect([file, command]).toEqual(['gh', 'api']);
        if (path === `${api}/pulls/1`) return [pr.state, pr.branch, pr.source, pr.base].join('\t');
        const matching = `${api}/git/matching-refs/tags/`;
        if (path.startsWith(matching)) {
            const prefix = decodeURIComponent(path.slice(matching.length));
            return [...refs]
                .filter(([name]) => name.startsWith(prefix))
                .map(([name, object]) => `refs/tags/${name}\t${object === 'manual' ? 'commit' : 'tag'}\t${object}`)
                .join('\n');
        }
        if (path === `${api}/git/tags/owned`) return owner;
        if (path === `${api}/git/tags/foreign`) return 'DSH preview PR #10';
        if (path === `${api}/releases` && args.includes('--paginate')) {
            return [...releases]
                .filter(([name]) => args.at(-1)?.includes(JSON.stringify(name)))
                .map(([, entry]) => JSON.stringify(entry))
                .join('\n');
        }
        expect(args).toEqual(['-X', 'DELETE']);
        writes.push(path);
        for (const [name, entry] of releases) {
            if (path === `${api}/releases/${entry.id}`) {
                releases.delete(name);
                return '';
            }
        }
        const prefix = `${api}/git/refs/tags/`;
        if (path.startsWith(prefix) && refs.delete(decodeURIComponent(path.slice(prefix.length)))) return '';
        throw new Error(`Неожиданный запрос: ${path}`);
    });
    gh.spawnSync.mockReset().mockImplementation((file, [command, path = '']) => {
        expect([file, command]).toEqual(['gh', 'api']);
        const prefix = `${api}/releases/tags/`;
        expect(path.startsWith(prefix)).toBe(true);
        const entry = releases.get(decodeURIComponent(path.slice(prefix.length)));
        if (entry) return { status: 0, stdout: JSON.stringify(entry), stderr: '' };
        return { status: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };
    });
    return { pr, refs, releases, writes };
}

describe('Очистка предварительных выпусков', () => {
    test('при закрытии удаляет оба формата своих тегов после выпусков, повторная очистка ничего не меняет', () => {
        const { refs, releases, writes } = fakeGithub();
        refs.set(legacy, 'owned');
        releases.set(legacy, { ...release, id: 2, body: owner });
        cleanupPreview('1', repository);
        expect([...refs]).toEqual([]);
        expect([...releases]).toEqual([]);
        const expected = [`${api}/releases/2`, `${api}/git/refs/tags/${legacy}`, `${api}/releases/1`, `${api}/git/refs/tags/${tag}`];
        expect(writes).toEqual(expected);
        cleanupPreview('1', repository);
        expect(writes).toEqual(expected);
    });

    test('при смене базы с main удаляет также свой тег без выпуска', () => {
        const { pr, releases, writes } = fakeGithub();
        pr.state = 'open';
        pr.base = 'develop';
        pr.branch = 'feature/versions-support';
        releases.clear();
        cleanupPreview('1', repository);
        expect(writes).toEqual([`${api}/git/refs/tags/${tag}`]);
    });

    test.each([
        { state: 'open', base: 'main' },
        { state: 'open', base: '' },
        { state: 'unknown' },
        { source: 'fork/repo' },
        { source: '' },
        { branch: 'docs/versions-support' }
    ])('не ищет теги, если текущее состояние PR не допускает очистку: %j', changes => {
        const { pr } = fakeGithub();
        Object.assign(pr, changes);
        cleanupPreview('1', repository);
        expect(gh.execFileSync).toHaveBeenCalledTimes(1);
        expect(gh.spawnSync).not.toHaveBeenCalled();
    });

    test('не трогает чужие и неаннотированные теги и имена без корректной версии', () => {
        const { refs, writes } = fakeGithub();
        refs.set(tag, 'foreign');
        refs.set(legacy, 'manual');
        refs.set('versions-support-v02.0.0', 'owned');
        cleanupPreview('1', repository);
        expect(gh.spawnSync).not.toHaveBeenCalled();
        expect(writes).toEqual([]);
    });

    test.each([
        { prerelease: false },
        { body: 'DSH preview PR #10' },
        { body: '<!-- DSH preview PR #10 -->' },
        { body: `Описание\n<!-- ${owner} -->` }
    ])('сохраняет даже свой тег, если выпуск не принадлежит PR: %j', changes => {
        const { releases, writes } = fakeGithub();
        releases.set(tag, { ...release, ...changes });
        cleanupPreview('1', repository);
        expect(gh.spawnSync).toHaveBeenCalledTimes(1);
        expect(writes).toEqual([]);
    });

    test('при 404 проверяет список выпусков и сохраняет тег с чужим черновиком', () => {
        const { releases, writes } = fakeGithub();
        releases.set(tag, { ...release, body: 'Чужой черновик' });
        gh.spawnSync.mockReturnValueOnce({ status: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' });
        cleanupPreview('1', repository);
        expect(writes).toEqual([]);
    });

    test('ошибку доступа к выпуску не принимает за отсутствие выпуска', () => {
        const { writes } = fakeGithub();
        gh.spawnSync.mockReturnValueOnce({ status: 1, stdout: '', stderr: 'gh: Forbidden (HTTP 403)' });
        expect(() => cleanupPreview('1', repository)).toThrow(/HTTP 403/);
        expect(writes).toEqual([]);
    });

    test('не удаляет тег, если удалить выпуск не удалось', () => {
        const { refs, writes } = fakeGithub();
        gh.spawnSync.mockReturnValueOnce({ status: 0, stdout: JSON.stringify({ ...release, id: 2 }), stderr: '' });
        expect(() => cleanupPreview('1', repository)).toThrow(/releases\/2/);
        expect(writes).toEqual([`${api}/releases/2`]);
        expect(refs.has(tag)).toBe(true);
    });

    test('отклоняет некорректный номер PR и пустой репозиторий до запроса', () => {
        fakeGithub();
        expect(() => cleanupPreview('0', repository)).toThrow(/номер PR/);
        expect(() => cleanupPreview('1', '')).toThrow(/репозиторий/);
        expect(gh.execFileSync).not.toHaveBeenCalled();
        expect(gh.spawnSync).not.toHaveBeenCalled();
    });
});
