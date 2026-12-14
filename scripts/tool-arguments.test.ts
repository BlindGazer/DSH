import { expect, test } from 'vitest';
import { checkToolArguments } from './tool-arguments.ts';

test.each([
    '--outputFile=report',
    '--output-file.junit',
    '--coverage.reportsDirectory',
    '--root',
    '-r',
    '--config',
    '--configLoader=bundle',
    '--fs-module-cache-path=other',
    '--fsModuleCachePath',
    '--reporter=json',
    '--reporter',
    '--reporter=blob',
    '--api.allowWrite'
])('rejects Vitest path override %s', option => {
    expect(() => checkToolArguments(['run', option, 'other'], 'vitest')).toThrow('do not allow');
});

test.each(['--outDir', '--out-dir=other', '--manifest=other', '-c'])('rejects Vite path override %s', option => {
    expect(() => checkToolArguments(['build', option], 'vite')).toThrow('do not allow');
});

test('allows test filters, concurrency and console reporters', () => {
    expect(() => checkToolArguments(['run', 'test.ts', '-t', 'text', '--maxWorkers=1', '--reporter=dot'], 'vitest')).not.toThrow();
});
