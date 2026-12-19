import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, expect, test } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { matchInstructionRedirect, readDenial, resolveInstructionDestination } from '../src/host/services/instructionRedirection.ts';
import { extractFileOperation, fileBatch, projectPaths } from '../src/host/services/preflight.ts';
import type { RouterAgent, RouterMessage } from '../src/host/services/sessionController.ts';
import { DEFAULT_PROJECT_SETTINGS } from '../src/shared/index.ts';

const root = fileURLToPath(new URL('../examples/demo-project', import.meta.url));
const signal = new AbortController().signal;
const toolStep = { declarations: [{ name: 'write' }, { name: 'read' }] };

function testAgent(messages: RouterMessage[] = []): RouterAgent {
    return {
        id: 'agent-test',
        status: 'idle',
        session: { id: 'session-test', header: {}, deriveMessages: () => messages },
        inbox: { nextTurn: [], nextStep: [] },
        runMaintenance: async action => action({ throwIfAborted() {} })
    };
}

test('preflights every supported file call in the assistant batch', () => {
    const calls = [
        { type: 'tool-call', id: 'read-1', name: 'read', arguments: JSON.stringify({ file_path: 'src/a.ts' }) },
        { type: 'tool-call', id: 'write-1', name: 'write', arguments: JSON.stringify({ file_path: 'src/b.ts', content: 'x' }) },
        { type: 'tool-call', id: 'grep-1', name: 'grep', arguments: JSON.stringify({ pattern: 'x' }) }
    ];
    const agent = testAgent([{ role: 'assistant', content: calls }]);
    const batch = fileBatch(agent, { signal, toolStep, callId: 'read-1', name: 'read', arguments: { file_path: 'src/a.ts' } });
    assert.equal(batch.error, undefined);
    assert.deepEqual(
        batch.calls.map(({ callId }) => callId),
        ['read-1', 'write-1']
    );
    assert.deepEqual(
        batch.calls.map(call => ('paths' in call ? call.paths?.[0] : undefined)),
        ['src/a.ts', 'src/b.ts']
    );
});

test('uses RC1 patch syntax, not headers inside added text, and includes both sides of a move', () => {
    const input = [
        '*** Begin Patch',
        '*** Add File: first',
        '+*** Delete File: not-a-target',
        '*** Update File: second',
        '@@',
        '-old',
        '+new',
        '*** Delete File: third',
        '*** Update File: source',
        '*** Move to: last',
        '@@',
        '-old',
        '+new',
        '*** End Patch'
    ].join('\r\n');
    assert.deepEqual(extractFileOperation('apply_patch', { input }), { paths: ['first', 'second', 'third', 'source', 'last'] });
});

test.each([
    undefined,
    '',
    '*** Begin Patch\n*** End Patch',
    '*** Begin Patch\n*** Delete File: a\0b\n*** End Patch',
    '*** Begin Patch\n*** Update File: a\n*** Move to: b\n*** End Patch'
])('rejects incomplete or invalid patch targets: %j', input => {
    assert.match(extractFileOperation('apply_patch', { input }).error ?? '', /apply_patch/);
});

test.each(['enter_worktree', 'exit_worktree', 'change_host'])('rejects %s between file calls but not before them', name => {
    const read = { type: 'tool-call', id: 'first', name: 'read', arguments: '{"file_path":"src/a"}' };
    const last = { ...read, id: 'last', name: 'write' };
    const transition = { type: 'tool-call', id: 'switch', name, arguments: '{}' };
    const exec = { signal, toolStep, callId: 'first', name: 'read', arguments: { file_path: 'src/a' } };
    const before = fileBatch(testAgent([{ role: 'assistant', content: [transition, read, last] }]), exec);
    expect(before.error).toBeUndefined();
    const between = fileBatch(testAgent([{ role: 'assistant', content: [read, transition, last] }]), exec);
    expect(between.error).toContain(name);
    expect(between.calls.map(call => call.callId)).toEqual(['first', 'last']);
});

test('rejects malformed known file tools and missing batches', () => {
    assert.match(extractFileOperation('write', {}).error ?? '', /file_path/);
    assert.match(fileBatch(testAgent(), { signal, callId: 'missing', name: 'read', arguments: {} }).error ?? '', /batch is unavailable/);
});

test('resolves relative and absolute paths within the bound project only', async () => {
    assert.deepEqual(await projectPaths(root, root, 'src/app.ts'), ['src/app.ts']);
    assert.deepEqual(await projectPaths(root, root, path.join(root, 'src', 'app.ts')), ['src/app.ts']);
    assert.deepEqual(await projectPaths(root, root, path.resolve(root, '..', 'other-project', 'app.ts')), []);
});

test('matches only enabled root names and selected root directories', () => {
    const settings = {
        redirectRootInstructionFiles: true,
        rootInstructionFileNames: ['AGENTS.md'],
        redirectInstructionDirectories: true,
        instructionDirectoryNames: ['.cursor', '.claude']
    };
    assert.equal(matchInstructionRedirect(['AGENTS.md'], settings), 'AGENTS.md');
    assert.equal(matchInstructionRedirect(['src/AGENTS.md'], settings), undefined);
    assert.equal(matchInstructionRedirect(['.cursor/rules/example.mdc'], settings), 'rules/example.mdc');
    assert.equal(matchInstructionRedirect(['.unused/rules/example.mdc'], settings), undefined);
    assert.equal(matchInstructionRedirect(['agents/AGENTS.md'], settings), undefined);
    assert.equal(matchInstructionRedirect(['.cursor/rules/example.mdc', 'agents/rules/example.mdc'], settings), 'rules/example.mdc');
    assert.equal(matchInstructionRedirect(['.cursor/rules/example.mdc', 'AGENTS.md'], settings), 'rules/example.mdc');
    assert.equal(matchInstructionRedirect(['AGENTS.md'], { ...settings, redirectRootInstructionFiles: false }), undefined);
    assert.equal(
        matchInstructionRedirect(['.cursor/rules/example.mdc'], { ...settings, redirectInstructionDirectories: false }),
        undefined
    );
});

test('resolves only files inside the project agents directory', async () => {
    const project = await mkdtemp(path.join(testTempDir(), `dsh-router-redirect-${randomUUID()}-`));
    const agents = path.join(project, 'agents');
    try {
        await mkdir(path.join(agents, 'rules'), { recursive: true });
        const destination = path.join(agents, 'rules', 'example.mdc');
        await writeFile(destination, 'target content', 'utf8');
        assert.equal(await resolveInstructionDestination(agents, 'rules/example.mdc'), await realpath(destination));
        await expect(resolveInstructionDestination(agents, '../outside.md')).rejects.toThrow(/safe project-relative path/);
        await expect(resolveInstructionDestination(agents, path.join(path.parse(project).root, 'outside.md'))).rejects.toThrow(
            /safe project-relative path/
        );
        await expect(resolveInstructionDestination(agents, 'missing.md')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
        await rm(project, { recursive: true, force: true });
    }
});

test('does not offer the original through an agents junction pointing back to the project', async ({ onTestFinished }) => {
    const project = await mkdtemp(path.join(testTempDir(), 'dsh-router-self-'));
    onTestFinished(() => rm(project, { recursive: true, force: true }));
    await writeFile(path.join(project, 'AGENTS.md'), 'original');
    await symlink(project, path.join(project, 'agents'), 'junction');
    expect(await readDenial(project, ['AGENTS.md'], { ...DEFAULT_PROJECT_SETTINGS, redirectRootInstructionFiles: true })).toMatch(/unsafe/);
});

test('resolves a junction but does not suggest a replacement outside agents', async context => {
    const temporary = await mkdtemp(path.join(testTempDir(), `dsh-router-redirect-link-${randomUUID()}-`));
    const project = path.join(temporary, 'project');
    const agents = path.join(project, 'agents');
    const outside = path.join(temporary, 'outside');
    const link = path.join(agents, 'linked');
    try {
        await mkdir(agents, { recursive: true });
        await mkdir(outside);
        await writeFile(path.join(outside, 'secret.md'), 'outside content', 'utf8');
        try {
            await symlink(outside, link, 'junction');
        } catch (error) {
            if (
                process.platform === 'win32' &&
                error instanceof Error &&
                'code' in error &&
                typeof error.code === 'string' &&
                ['EACCES', 'EPERM'].includes(error.code)
            )
                return context.skip('directory junctions are unavailable');
            throw error;
        }
        expect(await resolveInstructionDestination(agents, 'linked/secret.md')).toBe(await realpath(path.join(outside, 'secret.md')));
        expect(
            await readDenial(project, ['.cursor/linked/secret.md'], { ...DEFAULT_PROJECT_SETTINGS, redirectInstructionDirectories: true })
        ).toMatch(/unsafe/);
    } finally {
        await rm(link, { recursive: true, force: true });
        await rm(temporary, { recursive: true, force: true });
    }
});
