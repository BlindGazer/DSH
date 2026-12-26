import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { GitHub } from './github-release.ts';
import { labelDigest, latestStable, nextVersion, previewPattern, previewVersion, releaseType } from './release-version.ts';
import { createTemporary } from './temporary.ts';

const labels = (...names: string[]) => names.map(name => ({ name }));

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
        [[], '1.1.3'],
        [['release:minor'], '1.2.0'],
        [['release:major'], '2.0.0'],
        [['release:skip'], '1.1.3']
    ] as const)('для %j использует базу %s и номера PR, запуска и попытки', (names, base) => {
        const version = previewVersion('1.1.2', labels(...names), 8, 42, 1);
        expect(version).toBe(`${base}-pr.8.42.1`);
        expect(version).toMatch(previewPattern);
        expect(previewVersion('1.1.2', labels(...names), 8, 42, 2)).toBe(`${base}-pr.8.42.2`);
    });

    test('проверяет метки и стабильный тег даже при пропуске выпуска', () => {
        expect(() => previewVersion('1.1.2', labels('release:skip', 'release:minor'), 8, 42, 1)).toThrow(/Конфликт/);
        expect(() => previewVersion('1.1.2-rc.1', labels('release:skip'), 8, 42, 1)).toThrow(/стабильн/);
    });

    test.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('отклоняет неверный идентификатор %s', value => {
        expect(() => previewVersion('1.1.2', [], value, 42, 1)).toThrow(/PR/);
        expect(() => previewVersion('1.1.2', [], 8, value, 1)).toThrow(/PR/);
        expect(() => previewVersion('1.1.2', [], 8, 42, value)).toThrow(/PR/);
    });

    test.each([
        '1.2.0',
        '1.2.0-rc.1',
        '01.2.0-pr.8.42.1',
        '1.2.0-pr.08.42.1',
        '1.2.0-pr.8.0.1',
        '1.2.0-pr.8.42.0',
        '1.2.0-pr.8.42',
        '1.2.0-pr.8.42.1+extra',
        '1.2.0-pr.8.42.1\n'
    ])('не принимает %j за номер Pre-release', version => {
        expect(previewPattern.test(version)).toBe(false);
    });
});
