import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { GitHub } from './github-release.ts';
import { labelDigest, latestStable, nextVersion, previewPattern, previewTag, previewVersion, releaseType } from './release-version.ts';
import { createTemporary } from './temporary.ts';

const labels = (...names: string[]) => names.map(name => ({ name }));
const branchVersion = (...names: string[]) => previewVersion('1.1.2', labels(...names), 'feature/branch');

test('последний выпуск требует доступного стабильного релиза и его тега', async () => {
    const stable = { tag_name: '1.1.2', draft: false, prerelease: false };
    const lookup = (release?: typeof stable, tag = '1.1.2') =>
        latestStable(
            new GitHub('example/repo', 'test', async url => {
                if (String(url).endsWith('/releases/latest')) return release ? Response.json(release) : new Response(null, { status: 404 });
                expect(String(url)).toMatch(/\/git\/ref\/tags\/1\.1\.2$/);
                return Response.json({ ref: `refs/tags/${tag}`, object: { type: 'commit', sha: 'a'.repeat(40) } });
            })
        );
    await expect(lookup(stable)).resolves.toBe('1.1.2');
    await expect(lookup()).rejects.toThrow('404');
    await expect(lookup(stable, '1.1.1')).rejects.toThrow(/тег/);
    for (const change of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.1.2' }]) {
        await expect(lookup({ ...stable, ...change })).rejects.toThrow(/стабильного/);
    }
});

function runEvent(cwd: string, payload: string) {
    const event = join(cwd, 'event.json');
    const output = join(cwd, 'output');
    writeFileSync(event, payload);
    writeFileSync(output, '');
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'release-version.ts')], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output }
    });
    return { status: result.status, stderr: result.stderr, output: readFileSync(output, 'utf8') };
}

describe('Выбор выпуска по меткам PR', () => {
    test.each([
        [[], 'patch', '1.1.3'],
        [['bug', 'release:patch', 'release:minor-extra'], 'patch', '1.1.3'],
        [['release:minor', 'feature'], 'minor', '1.2.0'],
        [['release:major'], 'major', '2.0.0'],
        [['release:skip', 'docs'], 'skip', undefined]
    ] as const)('%j: тип %s и номер от подтверждённого тега', (names, expected, version) => {
        const type = releaseType(labels(...names));
        expect(type).toBe(expected);
        expect(nextVersion('1.1.2', type)).toBe(version);
    });

    test('привязывает запуск ко всем меткам независимо от их порядка', () => {
        const snapshot = labels('release:minor', 'feature');
        const digest = labelDigest(snapshot);
        expect(digest).toBe('a53f2cdad07ff8d84d451201baa1ded4d5f04d6d5f45539d7bc1550601c28bb5');
        expect(labelDigest(snapshot.toReversed())).toBe(digest);
        expect(labelDigest(labels('release:minor'))).not.toBe(digest);
    });

    test.each([
        ['minor', 'major'],
        ['skip', 'minor'],
        ['major', 'skip'],
        ['major', 'minor', 'skip']
    ])('запрещает конфликт начиная с %s и %s в обоих порядках', (...types) => {
        const list = labels(...types.map(type => `release:${type}`));
        for (const order of [list, list.toReversed()]) expect(() => releaseType(order)).toThrow(/Конфликт.*release:/);
    });

    test.each(['v1.1.2', '1.1.2-rc.1', '1.1.2+test', '1.1', '01.1.2', '1.1.2\n'])('не берёт за основу %j', version => {
        expect(() => nextVersion(version, 'patch')).toThrow(/стабильн/);
    });

    test('не округляет числовые компоненты', () => {
        expect(nextVersion('1.9007199254740992.9', 'minor')).toBe('1.9007199254740993.0');
    });

    test.each(['{}', '{"pull_request":{}}', '{"pull_request":{"labels":[{}]}}', '{"pull_request":{"labels":null}}'])(
        'не подменяет повреждённое событие %s выпуском patch',
        event => {
            using dir = createTemporary('tests');
            const result = runEvent(dir.path, event);
            expect(result.status).toBe(1);
            expect(result.stderr).toContain('снимка меток');
            expect(result.output).toBe('');
        }
    );

    test('пересчитывает тип на том же SHA по всему событию, а не по последней метке, сообщению или манифесту', () => {
        using dir = createTemporary('tests');
        const head = { sha: 'a'.repeat(40) };
        function check(names: string[], expected: string, version: string, message: string) {
            writeFileSync(join(dir.path, 'package.json'), JSON.stringify({ version }));
            const result = runEvent(
                dir.path,
                JSON.stringify({
                    label: { name: 'release:major' },
                    pull_request: { head, labels: labels(...names) },
                    commits: [{ message }]
                })
            );
            expect(result.status, result.stderr).toBe(expected ? 0 : 1);
            expect(result.output).toBe(expected ? `type=${expected}\nlabels=${labelDigest(labels(...names))}\n` : '');
        }
        check([], 'patch', '9.9.9', 'BREAKING CHANGE: major');
        check(['release:minor'], 'minor', '0.0.1', 'fix: patch');
        check(['release:minor'], 'minor', '88.0.0', 'release:skip');
        check(['release:minor', 'release:skip'], '', '88.0.0', 'ignore');
        check(['release:skip'], 'skip', '88.0.0', 'publish');
        check([], 'patch', '88.0.0', 'release:minor');
    });
});

describe('Версия Pre-release', () => {
    test.each([
        ['feature/DSH-0.4.0', 'dsh-0.4.0', '1.1.3-dsh-0.4.0'],
        ['feature/dsh-unused-code', 'dsh-unused-code', '1.1.3-dsh-unused-code'],
        ['bugfix/Router', 'router', '1.1.3-router']
    ])('%s сохраняет суффикс ветки', (ref, tag, expected) => {
        expect(previewTag(ref)).toBe(tag);
        expect(previewVersion('1.1.2', [], ref)).toBe(expected);
        expect(expected).toMatch(previewPattern);
    });

    test('учитывает метки и не подменяет пропуск повышением patch', () => {
        expect(branchVersion('release:minor')).toBe('1.2.0-branch');
        expect(branchVersion('release:major')).toBe('2.0.0-branch');
        expect(() => branchVersion('release:skip')).toThrow(/skip/);
        expect(() => branchVersion('release:skip', 'release:minor')).toThrow(/Конфликт/);
    });

    test.each([
        'other/branch',
        'feature/',
        'feature/pr-10',
        'feature/1.1.2',
        'bugfix/a.01',
        'feature/x/y',
        'feature/z.lock',
        'feature/a\nb'
    ])('не превращает %j в неоднозначный тег', ref => {
        expect(() => previewTag(ref)).toThrow();
    });

    test.each(['1.2.0', '01.2.0-branch', '1.2.0-pr.8.42.1', '1.2.0-a.01', '1.2.0-b+extra', '1.2.0-b\n'])(
        'не принимает %j за номер Pre-release',
        version => {
            expect(previewPattern.test(version)).toBe(false);
        }
    );

    test('готовит все семь пакетов во временной копии без номера попытки', () => {
        using dir = createTemporary('tests');
        const cwd = dir.path;
        const packages = [
            'dsh-agents-router',
            'dsh-core',
            'dsh-logger',
            'dsh-logger-core',
            'dsh-openai-hub',
            'dsh-proxy-provider',
            'dsh-workspace-manager'
        ];
        const paths = ['', ...packages.map(name => `packages/${name}`)];
        for (const path of paths) {
            mkdirSync(join(cwd, path), { recursive: true });
            writeFileSync(join(cwd, path, 'package.json'), readFileSync(new URL(`../${path}/package.json`, import.meta.url)));
        }
        const event = join(cwd, 'event.json');
        const env = join(cwd, 'env');
        writeFileSync(event, JSON.stringify({ pull_request: { labels: [], head: { ref: 'feature/DSH-0.4.0' } } }));
        const result = spawnSync(process.execPath, [join(import.meta.dirname, 'prepare-preview.ts')], {
            cwd,
            encoding: 'utf8',
            env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_ENV: env, GITHUB_EVENT_PATH: event, STABLE_TAG: '1.1.2' }
        });
        expect(result.status, result.stderr).toBe(0);
        expect(readFileSync(env, 'utf8')).toBe('PREVIEW_VERSION=1.1.3-dsh-0.4.0\n');
        for (const path of paths) expect(JSON.parse(readFileSync(join(cwd, path, 'package.json'), 'utf8')).version).toBe('1.1.3-dsh-0.4.0');
    });
});
