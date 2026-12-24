import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanupPreview } from './release-tags.ts';

const gh = vi.hoisted(() => vi.fn<(file: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => string>());
vi.mock('node:child_process', () => ({ execFileSync: gh }));

afterEach(() => vi.unstubAllEnvs());

const repository = 'example/repo';
const owner = 'DSH preview PR #1';
const head = 'a'.repeat(40);
const other = 'b'.repeat(40);
const tag = 'versions-support-v2.0.10';
const legacy = `DSH-42-${tag}`;
const release = { id: 1, tag_name: tag, prerelease: true, body: `<!-- ${owner} -->\r\n\r\nОписание` };
const deletion = ['releases/1', `git/refs/tags/${tag}`];

function fakeGithub() {
    vi.stubEnv('GH_TOKEN', 'fixture');
    vi.stubEnv('GITHUB_REPOSITORY', repository);
    const pr = {
        number: 1,
        state: 'closed',
        head: { ref: 'bugfix/DSH-42-versions-support', sha: head, repo: { full_name: repository } },
        base: { ref: 'main', sha: other, repo: { full_name: repository } }
    };
    const branch = { ref: `refs/heads/${pr.head.ref}`, object: { sha: head, type: 'commit' } };
    const refs = new Map<string, { sha: string; type: string }>();
    const annotations = new Map<string, { sha: string; tag: string; message: string }>();
    const add = (name: string, message = owner) => {
        const sha = (annotations.size + 1).toString(16).padStart(40, '0');
        const annotation = { sha, tag: name, message };
        annotations.set(sha, annotation);
        refs.set(name, { sha, type: 'tag' });
        return annotation;
    };
    const annotation = add(tag, `${owner}\n`);
    const releases = new Map([[1, { ...release }]]);
    const writes: string[] = [];
    const before = vi.fn<(path: string) => void>();
    gh.mockReset().mockImplementation((file, [command, url = '', ...args], { cwd, env }) => {
        expect([file, command]).toEqual(['gh', 'api']);
        expect(cwd).toContain(join('.temp', 'tests', 'run-'));
        expect(env).toMatchObject({ HOME: cwd, GH_CONFIG_DIR: join(cwd, 'gh'), GH_HOST: 'github.com', GH_TOKEN: 'fixture' });
        expect(env.GITHUB_TOKEN).toBeUndefined();
        const api = `repos/${repository}/`;
        expect(url.startsWith(api)).toBe(true);
        const path = decodeURIComponent(url.slice(api.length));
        if (args.includes('DELETE')) {
            expect(args).toEqual(['-X', 'DELETE']);
            writes.push(path);
            before(path);
            if (path.startsWith('releases/') && releases.delete(Number(path.slice('releases/'.length)))) return '';
            if (path.startsWith('git/refs/tags/') && refs.delete(path.slice('git/refs/tags/'.length))) return '';
            throw new Error(`Неожиданное удаление: ${path}`);
        }
        before(path);
        if (path === 'pulls/1') return JSON.stringify(pr);
        if (path === `git/ref/heads/${pr.head.ref}`) return JSON.stringify(branch);
        const matching = 'git/matching-refs/tags/';
        if (path.startsWith(matching)) {
            const prefix = path.slice(matching.length);
            return JSON.stringify(
                [...refs].filter(([name]) => name.startsWith(prefix)).map(([name, object]) => ({ ref: `refs/tags/${name}`, object }))
            );
        }
        if (path.startsWith('git/tags/')) return JSON.stringify(annotations.get(path.slice('git/tags/'.length)));
        if (path.startsWith('git/ref/tags/')) {
            const name = path.slice('git/ref/tags/'.length);
            return JSON.stringify({ ref: `refs/tags/${name}`, object: refs.get(name) });
        }
        if (path === 'releases?per_page=100') {
            expect(args).toEqual(['--paginate', '--slurp']);
            return JSON.stringify([[{ ...release, tag_name: '1.0.0', prerelease: false, id: 50 }], [...releases.values()]]);
        }
        if (path.startsWith('releases/')) return JSON.stringify(releases.get(Number(path.slice('releases/'.length))));
        throw new Error(`Неожиданный запрос: ${path}`);
    });
    return { pr, refs, releases, writes, before, branch, add, annotation };
}

describe('Очистка прежних имён Pre-release', () => {
    test('после переименования ветки находит прежние имена только по доказанному владельцу', () => {
        const { pr, refs, releases, writes, add } = fakeGithub();
        pr.head.ref = 'bugfix/new-name';
        add(legacy);
        releases.set(2, { ...release, id: 2, tag_name: legacy, body: owner });
        add('older-v2.0.10', 'DSH preview PR #10');
        add('2.0.10');
        add('pr-1');
        cleanupPreview('1', repository);
        expect(writes.toSorted()).toEqual([...deletion, 'releases/2', `git/refs/tags/${legacy}`].toSorted());
        expect([...refs.keys()]).toEqual(['older-v2.0.10', '2.0.10', 'pr-1']);
    });
    test('при закрытии удаляет оба формата своих тегов после выпусков, повторная очистка ничего не меняет', () => {
        const { refs, releases, writes, add } = fakeGithub();
        add(legacy);
        releases.set(2, { ...release, id: 2, tag_name: legacy, body: owner });
        cleanupPreview('1', repository);
        expect([...refs]).toEqual([]);
        expect([...releases]).toEqual([]);
        const expected = [...deletion, 'releases/2', `git/refs/tags/${legacy}`];
        expect(writes).toEqual(expected);
        cleanupPreview('1', repository);
        expect(writes).toEqual(expected);
        for (const [, , { cwd }] of gh.mock.calls) expect(existsSync(cwd)).toBe(false);
    });

    test('при смене базы с main удаляет также свой тег без выпуска, кодирует части пути', () => {
        const { pr, refs, add, releases, writes } = fakeGithub();
        pr.state = 'open';
        pr.base.ref = 'develop';
        pr.head.ref = 'feature/tool/#improve';
        refs.clear();
        add('tool/#improve-v1.2.3-rc.1+build');
        releases.clear();
        cleanupPreview('1', repository);
        expect(writes).toEqual(['git/refs/tags/tool/#improve-v1.2.3-rc.1+build']);
        expect(gh.mock.calls.at(-1)?.[1][1]).toBe(`repos/${repository}/git/refs/tags/tool/%23improve-v1.2.3-rc.1%2Bbuild`);
    });

    test('после проверки нового выпуска удаляет прежнее имя для открытого PR в main', () => {
        const { pr, writes } = fakeGithub();
        pr.state = 'open';
        cleanupPreview('1', repository, head);
        expect(writes).toEqual(deletion);
    });

    test.each(['закрыт', 'другая база', 'новый SHA', 'ветка уже сдвинута', 'форк'])(
        'не переключает устаревшую миграцию в режим закрытия: %s',
        reason => {
            const { pr, branch, writes } = fakeGithub();
            if (reason !== 'закрыт') pr.state = 'open';
            if (reason === 'другая база') pr.base.ref = 'develop';
            if (reason === 'новый SHA') pr.head.sha = other;
            if (reason === 'ветка уже сдвинута') branch.object.sha = other;
            if (reason === 'форк') pr.head.repo.full_name = 'fork/repo';
            cleanupPreview('1', repository, head);
            expect(writes).toEqual([]);
        }
    );

    test.each([
        { state: 'open' },
        { state: 'unknown' },
        { number: 2 },
        { base: '' },
        { target: 'other/repo' },
        { source: 'fork/repo' },
        { source: '' },
        { branch: 'docs/versions-support' },
        { branch: 'feature/../versions-support' }
    ])('не ищет теги, если текущее состояние PR не допускает очистку: %j', changes => {
        const { pr } = fakeGithub();
        if ('state' in changes) pr.state = changes.state;
        if ('number' in changes) pr.number = changes.number;
        if ('base' in changes) pr.base.ref = changes.base;
        if ('target' in changes) pr.base.repo.full_name = changes.target;
        if ('source' in changes) pr.head.repo.full_name = changes.source;
        if ('branch' in changes) pr.head.ref = changes.branch;
        cleanupPreview('1', repository);
        expect(gh).toHaveBeenCalledTimes(1);
    });

    test('не трогает чужие, неаннотированные и стабильные теги, неверные версии и аннотации другого имени', () => {
        const { refs, writes, add, annotation } = fakeGithub();
        annotation.message = 'DSH preview PR #10';
        refs.set(legacy, { sha: other, type: 'commit' });
        add('versions-support-v02.0.0');
        add('versions-support-v2.0.11').tag = tag;
        add('versions-support-v2.0.12').sha = other;
        add('1.0.0');
        cleanupPreview('1', repository);
        expect(writes).toEqual([]);
    });

    test.each([
        { prerelease: false },
        { id: -1 },
        { body: 'DSH preview PR #10' },
        { body: '<!-- DSH preview PR #10 -->' },
        { body: `Описание\n<!-- ${owner} -->` }
    ])('сохраняет даже свой тег, если выпуск не принадлежит PR: %j', changes => {
        const { releases, writes } = fakeGithub();
        releases.set(1, { ...release, ...changes });
        cleanupPreview('1', repository);
        expect(writes).toEqual([]);
    });

    test('не удаляет тег и выпуск при наличии ещё и чужого черновика с тем же тегом', () => {
        const { releases, writes } = fakeGithub();
        releases.set(2, { ...release, id: 2, body: 'Чужой черновик' });
        cleanupPreview('1', repository);
        expect(writes).toEqual([]);
    });

    test.each(['переоткрытие', 'переименование', 'новая база', 'новый SHA', 'замена тега'])(
        'останавливается до удаления выпуска: %s',
        reason => {
            const { pr, refs, before, writes } = fakeGithub();
            before.mockImplementation(path => {
                if (!path.startsWith('releases?')) return;
                if (reason === 'переоткрытие') pr.state = 'open';
                if (reason === 'переименование') pr.head.ref = 'feature/versions-support';
                if (reason === 'новая база') pr.base.ref = 'other';
                if (reason === 'новый SHA') pr.head.sha = other;
                if (reason === 'замена тега') refs.set(tag, { sha: other, type: 'tag' });
            });
            cleanupPreview('1', repository);
            expect(writes).toEqual([]);
        }
    );

    test.each([{ prerelease: false }, { id: 2 }, { body: 'чужой' }, { tag_name: '1.2.3' }])(
        'проверяет выпуск ещё раз по ID: %j',
        changes => {
            const { releases, before, writes } = fakeGithub();
            before.mockImplementation(path => {
                if (path === 'releases/1') releases.set(1, { ...release, ...changes });
            });
            cleanupPreview('1', repository);
            expect(writes).toEqual([]);
        }
    );

    test('не удаляет прежний выпуск, если PR переоткрыт во время чтения по ID', () => {
        const { pr, before, writes } = fakeGithub();
        before.mockImplementation(path => {
            if (path === 'releases/1') pr.state = 'open';
        });
        cleanupPreview('1', repository);
        expect(writes).toEqual([]);
    });

    test.each(['переоткрытие', 'новый выпуск', 'замена тега', 'сдвиг ветки'])('после удаления выпуска сохраняет тег: %s', reason => {
        const { pr, branch, refs, releases, writes, before } = fakeGithub();
        if (reason === 'сдвиг ветки') pr.state = 'open';
        before.mockImplementation(path => {
            if (path !== 'releases/1' || !writes.length) return;
            if (reason === 'переоткрытие') pr.state = 'open';
            if (reason === 'сдвиг ветки') branch.object.sha = other;
            if (reason === 'новый выпуск') releases.set(2, { ...release, id: 2, prerelease: false });
            if (reason === 'замена тега') refs.set(tag, { sha: other, type: 'tag' });
        });
        cleanupPreview('1', repository, reason === 'сдвиг ветки' ? head : undefined);
        expect(writes).toEqual(['releases/1']);
        expect(refs.has(tag)).toBe(true);
    });

    test('не удаляет осиротевший тег, если во время поиска появился чужой выпуск', () => {
        const { releases, before, writes } = fakeGithub();
        releases.clear();
        let reads = 0;
        before.mockImplementation(path => {
            if (path.startsWith('releases?') && ++reads === 2) releases.set(1, { ...release, body: 'Чужой черновик' });
        });
        cleanupPreview('1', repository);
        expect(writes).toEqual([]);
    });

    test.each(['список', 'удаление'])('ошибку доступа к выпускам не принимает за отсутствие выпуска: %s', step => {
        const { refs, before, writes } = fakeGithub();
        before.mockImplementation(path => {
            if (step === 'список' ? path.startsWith('releases?') : writes.length) throw new Error('HTTP 403');
        });
        expect(() => cleanupPreview('1', repository)).toThrow(/HTTP 403/);
        expect(writes).toEqual(step === 'список' ? [] : ['releases/1']);
        expect(refs.has(tag)).toBe(true);
    });

    test('не считает повреждённую страницу подтверждением отсутствия выпуска', () => {
        const { releases, writes } = fakeGithub();
        Object.assign(releases.get(1) ?? {}, { tag_name: null });
        expect(() => cleanupPreview('1', repository)).toThrow(/список выпусков/);
        expect(writes).toEqual([]);
    });

    test('отклоняет некорректные параметры и отсутствие отдельного токена до вызова gh', () => {
        fakeGithub();
        for (const number of ['0', '1/2', '01', '9007199254740992']) expect(() => cleanupPreview(number, repository)).toThrow(/номер PR/);
        for (const name of ['', 'example/..', '../repo', 'example/a?b']) {
            vi.stubEnv('GITHUB_REPOSITORY', name);
            expect(() => cleanupPreview('1', name)).toThrow(/репозиторий/);
        }
        vi.stubEnv('GITHUB_REPOSITORY', repository);
        expect(() => cleanupPreview('1', 'another/repo')).toThrow(/репозиторий/);
        for (const sha of ['', 'abc', '0'.repeat(40), 'g'.repeat(40)]) expect(() => cleanupPreview('1', repository, sha)).toThrow(/SHA/);
        vi.stubEnv('GH_TOKEN', '');
        expect(() => cleanupPreview('1', repository)).toThrow(/GH_TOKEN/);
        expect(gh).not.toHaveBeenCalled();
    });
});
