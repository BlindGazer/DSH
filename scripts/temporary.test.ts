import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { expect, test, vi } from 'vitest';
import { testTempDir } from '../packages/test-temp.ts';
import { buildDirectory, createTemporary, localDirectory, repository } from './temporary.ts';

test('keeps suite data and child process defaults inside the repository', () => {
    const directory = testTempDir();
    expect(relative(repository, directory).split(sep)).toEqual([
        '.temp',
        'tests',
        expect.stringMatching(/^run-/),
        expect.stringMatching(/^suite-/)
    ]);
    expect(tmpdir()).toBe(directory);
    execFileSync(
        process.execPath,
        [
            '-e',
            `
        const os = require('node:os');
        const { join } = require('node:path');
        if (os.tmpdir() !== process.argv[1] || os.homedir() !== process.argv[1]) process.exit(1);
        require('node:fs').writeFileSync(join(os.tmpdir(), 'child.txt'), 'ok');
    `,
            directory
        ],
        { cwd: repository }
    );
    expect(existsSync(join(directory, 'child.txt'))).toBe(true);
});

test('overrides inherited npm paths regardless of case and clears Git tracing before Vitest starts', () => {
    const directory = testTempDir();
    execFileSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `
        import {testIsolation} from './configs/vitest-temp.ts';
        import assert from 'node:assert/strict';
        import {join} from 'node:path';
        const run = testIsolation.env.DSH_TEST_RUN;
        assert.equal(process.env.GIT_TRACE, undefined);
        assert.equal(process.env.GITHUB_STEP_SUMMARY, undefined);
        assert.equal(process.env.VITEST_FS_MODULE_CACHE_PATH, undefined);
        assert.equal(testIsolation.fsModuleCachePath, join(run, 'modules'));
        for (const [name,path] of Object.entries({npm_config_cache:join(run,'cache','npm'), npm_config_logs_dir:join(run,'cache','logs'), npm_config_pack_destination:run})) {
            assert.deepEqual(Object.entries(process.env).filter(([key]) => key.toLowerCase() === name).map(([,value]) => value),[path]);
        }
    `
        ],
        {
            cwd: repository,
            env: {
                ...process.env,
                GIT_TRACE: join(directory, 'trace'),
                GITHUB_STEP_SUMMARY: join(directory, 'summary'),
                VITEST_FS_MODULE_CACHE_PATH: join(directory, 'cache-override'),
                NPM_CONFIG_CACHE: directory,
                NPM_CONFIG_LOGS_DIR: directory,
                NPM_CONFIG_PACK_DESTINATION: directory
            }
        }
    );
});

test('rejects a missing run instead of falling back to system temp', () => {
    vi.stubEnv('DSH_TEST_RUN', undefined);
    try {
        expect(() => testTempDir()).toThrow('isolated .temp/tests');
    } finally {
        vi.unstubAllEnvs();
    }
});

test('removes only the failed run and does not follow a redirected directory', () => {
    const other = testTempDir();
    const marker = join(other, 'keep');
    writeFileSync(marker, 'keep');
    let failed = '';
    expect(() => {
        using run = createTemporary('tests');
        failed = run.path;
        const link = join(failed, 'link');
        symlinkSync(other, link, 'junction');
        expect(() => localDirectory(...relative(repository, link).split(sep), 'escaped')).toThrow('local directory');
        expect(() => buildDirectory(...relative(repository, failed).split(sep))).toThrow('Linked build output');
        mkdirSync(join(failed, 'data'));
        throw new Error('fixture failure');
    }).toThrow('fixture failure');
    expect(existsSync(failed)).toBe(false);
    expect(existsSync(marker)).toBe(true);
    expect(existsSync(join(other, 'escaped'))).toBe(false);
});
