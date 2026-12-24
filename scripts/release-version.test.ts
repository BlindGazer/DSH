import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { nextVersion, releaseType } from './release-version.ts';
import { createTemporary } from './temporary.ts';

const labels = (...names: string[]) => names.map(name => ({ name }));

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
            expect(result.output).toBe(expected ? `type=${expected}\n` : '');
        }
        check([], 'patch', '9.9.9', 'BREAKING CHANGE: major');
        check(['release:minor'], 'minor', '0.0.1', 'fix: patch');
        check(['release:minor'], 'minor', '88.0.0', 'release:skip');
        check(['release:minor', 'release:skip'], '', '88.0.0', 'ignore');
        check(['release:skip'], 'skip', '88.0.0', 'publish');
        check([], 'patch', '88.0.0', 'release:minor');
    });
});
