import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { GitHub } from './github-release.ts';
import { sourceVersion } from './release-manifests.ts';
import {
    canPublish,
    checkReleaseVersion,
    compareVersions,
    latestStable,
    previewPattern,
    previewTag,
    previewVersion,
    releaseType
} from './release-version.ts';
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

describe('Решение о выпуске', () => {
    test.each(['feature/DSH-0.4.0', 'bugfix/Router'])('только внутренний проект и без пропуска: %s', ref => {
        const unrelated = labels('release:minor', 'release:major', 'release:patch', 'bug');
        expect(canPublish(ref, true, true, unrelated)).toBe(true);
        expect(canPublish(ref, true, true, [...unrelated, ...labels('release:skip')])).toBe(false);
        expect(canPublish(ref, true, true, labels('Release:Skip'))).toBe(false);
        expect(canPublish(ref, false, true, [])).toBe(false);
        expect(canPublish(ref, true, false, [])).toBe(false);
        expect(previewVersion('2.0.0', unrelated, ref)).toBe(`2.0.0-${previewTag(ref)}`);
        expect(() => previewVersion('2.0.0', labels('release:skip'), ref)).toThrow(/skip/);
    });

    test.each(['pipeline/dsh-11', 'Feature/branch', 'BUGFIX/branch', 'test/feature/topic', 'feature/'])('нет выпуска: %s', ref => {
        expect(canPublish(ref, true, true, [])).toBe(false);
        expect(canPublish(ref, true, true, labels('release:major'))).toBe(false);
    });

    test('повреждённый снимок не равен отсутствию метки', () => {
        for (const value of ['null', '{}', '[{}]', '[{"name":""}]']) expect(() => releaseType(JSON.parse(value))).toThrow(/снимка меток/);
    });

    test('совпадение исключает только стабильную публикацию, понижение - ошибка', () => {
        using log = vi.spyOn(console, 'log').mockImplementation(() => {});
        expect(checkReleaseVersion('2.0.0', '1.99.9')).toBe(true);
        expect(() => checkReleaseVersion('1.9.0', '1.10.0')).toThrow(/ниже/);
        expect(log).not.toHaveBeenCalled();
        expect(checkReleaseVersion('1.1.2', '1.1.2')).toBe(false);
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/^::warning::.*1\.1\.2/));
        expect(previewVersion('1.1.2', [], 'feature/DSH-0.4.0')).toBe('1.1.2-dsh-0.4.0');
        expect(compareVersions('1.9007199254740992.9', '1.9007199254740993.0')).toBeLessThan(0);
    });

    test.each(['v1.1.2', '1.1.2-rc.1', '1.1.2+test', '1.1', '01.1.2', '1.1.2\n'])('нельзя выпускать %j', version => {
        expect(() => checkReleaseVersion(version, '1.1.2')).toThrow(/стабильн/);
        expect(() => checkReleaseVersion('1.1.2', version)).toThrow(/стабильн/);
        expect(() => previewVersion(version, [], 'feature/topic')).toThrow(/стабильн/);
    });
});

test('проверяет версии корня и всех пакетов по точной ревизии без чтения рабочей копии', () => {
    using temp = createTemporary('tests');
    const cwd = temp.path;
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd, encoding: 'utf8' }).trim();
    git('init', '-q', '--template=', '-b', 'main');
    const paths = ['', 'packages/dsh-core', 'packages/dsh-other'];
    for (const path of paths) {
        mkdirSync(join(cwd, path), { recursive: true });
        writeFileSync(join(cwd, path, 'package.json'), '{"version":"1.1.2"}');
    }
    const save = () => {
        git('add', '-A');
        return git('commit-tree', git('write-tree'), '-m', 'test');
    };
    const baseline = save();
    writeFileSync(join(cwd, 'packages/dsh-other/package.json'), '{"version":"1.1.3"}');
    expect(sourceVersion(baseline, cwd)).toBe('1.1.2');
    const mismatch = save();
    expect(() => sourceVersion(mismatch, cwd)).toThrow('dsh-other');
    writeFileSync(join(cwd, 'package.json'), '{"version":"1.1.2","version":"1.1.3"}');
    const duplicate = save();
    expect(() => sourceVersion(duplicate, cwd)).toThrow('single version');
    expect(() => sourceVersion('HEAD', cwd)).toThrow('SHA');
});

describe('Версия Pre-release', () => {
    test.each([
        ['feature/DSH-0.4.0', 'dsh-0.4.0', '1.1.3-dsh-0.4.0'],
        ['feature/dsh-unused-code', 'dsh-unused-code', '1.1.3-dsh-unused-code'],
        ['bugfix/Router', 'router', '1.1.3-router']
    ])('%s сохраняет суффикс ветки', (ref, tag, expected) => {
        expect(previewTag(ref)).toBe(tag);
        expect(previewVersion('1.1.3', [], ref)).toBe(expected);
        expect(expected).toMatch(previewPattern);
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
});
