import { testRegistry } from './migration/registry.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { testTempDir } from '../../test-temp.ts';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { FsTargetKey } from '@deepseek-ai/dsh-fs';
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local';
import { createUserMessage, type ToolCallId, type UserMessage } from '@deepseek-ai/dsh-llm';
import type { ToolDefinition, ToolDispatchExecution, ToolExecutionToken, ToolHostId } from '@deepseek-ai/dsh-tools';
import { WorkingDirectoryService } from '@deepseek-ai/dsh-working-directory';
import { expect, it, onTestFinished, vi } from 'vitest';
import { WorkspaceDirectoriesProvider } from '../src/index.ts';
import { AddirStorage, getDefaultStoragePath } from '../src/host/services/AddirStorage.ts';
import { WorkspaceLinks } from '../src/host/services/WorkspaceLinks.ts';
import { createAddTool, createListTool, createRemoveTool } from '../src/host/tools/workspaceDirectoryTools.ts';

const patch = (body: string) => `*** Begin Patch\n${body}\n*** End Patch`;
const move = (from: string, to: string) => `*** Update File: ${from}\n*** Move to: ${to}\n@@\n-old\n+new`;
const remote = { id: 'test-host' as ToolHostId, cwd: '/remote/project' };

function prefixed(name: string) {
    const original: ToolDefinition = {
        name, description: name, parameters: {}, host: 'bound',
        output: { schema: { type: 'string' }, render: () => [] },
        async execute() { return 'accepted'; }
    };
    const alias = { ...original, name: `remote_${name}`, origin: original };
    return { name: alias.name, definition: alias };
}

async function setup(protectedLinks = true, enforceReadOnly = true) {
    const root = mkdtempSync(join(testTempDir(), 'workspace-guard-'));
    const ctx = new Context();
    onTestFinished(async () => {
        await ctx.fiber.dispose();
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        rmSync(root, { recursive: true, force: true });
    });
    vi.stubEnv('DSH_HOME', join(root, 'profile'));
    vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', root);
    const cwd = join(root, 'main');
    const locked = join(root, 'locked');
    const worktree = join(root, 'tree');
    for (const dir of [cwd, locked, worktree]) {
        mkdirSync(dir);
        writeFileSync(join(dir, 'source'), 'old\n');
    }
    symlinkSync(locked, join(worktree, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    const ownership = testRegistry(cwd);
    ctx.provide('workspaceRegistry', ownership.registry);
    let current = cwd;
    ctx.provide('sessionProjections', {
        register: ({ key }: { key: string }) => ({ stateOf: () => key === 'workingDirectory' ? current : null })
    });
    await ctx.plugin(LocalFileSystem, { cwd }).await();
    await ctx.plugin(WorkingDirectoryService, { defaultDirectory: cwd }).await();
    const ensure = vi.spyOn(ctx.workingDirectory, 'ensure');
    await ctx.plugin(WorkspaceDirectoriesProvider, {
        defaultDirectories: protectedLinks ? [{ path: locked, readOnly: true }] : [],
        enforceReadOnly, enableContextInjection: true, enableTools: false
    }).await();
    const session = {
        id: 'session', header: { cwd },
        append(_type: string | readonly object[], event?: object) {
            if (event && 'cwd' in event && typeof event.cwd === 'string') current = event.cwd;
        }
    } as Agent['session'];
    const fixture: Pick<Agent, 'ctx' | 'session' | 'inject'> = { ctx, session, inject() {} };
    const agent = fixture as Agent;
    const signal = new AbortController().signal;
    const next = vi.fn(async () => {
        writeFileSync(join(cwd, 'first'), 'new\n');
        return { isError: false as const, value: 'accepted', content: [] };
    });
    function dispatch(input: string, overrides: Partial<ToolDispatchExecution> = {}, beforeWrite?: (exec: ToolDispatchExecution) => Promise<void>) {
        const execution: ToolDispatchExecution = {
            callId: 'call' as ToolCallId, rootCallId: 'call' as ToolCallId, token: Symbol('call') as ToolExecutionToken,
            arguments: Object.freeze({ input }), agent, signal, name: 'apply_patch', ...overrides
        };
        return ctx.waterfall('tools/execute', Object.freeze(execution), async () => {
            await beforeWrite?.(execution);
            return next();
        });
    }
    function unchanged() {
        expect(next).not.toHaveBeenCalled();
        for (const dir of [cwd, locked, worktree]) {
            expect(readdirSync(dir).toSorted()).toEqual(dir === worktree ? ['link','source'] : ['source']);
            expect(readFileSync(join(dir, 'source'), 'utf8')).toBe('old\n');
        }
    }
    return { ctx, root, cwd, locked, worktree, agent, signal, ensure, next, dispatch, unchanged, ownership };
}

it.each([
    ['add', '*** Add File: ../locked/new/file\n+text'],
    ['delete', '*** Delete File: ../locked/source'],
    ['update', '*** Update File: ../locked/source\n@@\n-old\n+new'],
    ['move into', move('source', '../locked/new')],
    ['move out', move('../locked/source', 'new')],
    ['home source', move('~/locked/source', 'new')],
    ['home destination', move('source', '~/locked/new')]
])('rejects the entire patch before a protected final operation: %s', async (_, last) => {
    const h = await setup();
    await expect(h.dispatch(patch(`*** Add File: first\n+new\n${last}`))).rejects.toThrow('read-only');
    h.unchanged();
});

it('checks the nearest real parent of a new file from the active worktree, not the original project', async () => {
    const h = await setup();
    await h.ctx.workingDirectory.set(h.agent, h.worktree);
    await expect(h.dispatch(patch('*** Add File: link/missing/file\n+new'))).rejects.toThrow('read-only');
    expect(h.ensure).toHaveBeenCalledExactlyOnceWith(h.agent, h.signal);
    h.unchanged();
});

it.each(['broken',patch(''),patch('*** Update File: source'),patch('*** Add File: \n+x'),patch('*** Add File: bad\0path\n+x')])('fails closed on malformed input %j', async input => {
    const h = await setup();
    await expect(h.dispatch(input)).rejects.toThrow();
    h.unchanged();
});

it.each([
    ['write', 'file_path'], ['edit', 'file_path'], ['write_file', 'path'], ['edit_file', 'target']
])('checks %s from the active tree and again after returning to the project', async (name, field) => {
    const h = await setup();
    const request = { name, arguments: Object.freeze({ [field]: 'link/source' }) };
    await h.ctx.workingDirectory.set(h.agent, h.worktree);
    await expect(h.dispatch('', request)).rejects.toThrow('read-only');
    h.unchanged();
    await h.ctx.workingDirectory.set(h.agent, h.cwd);
    await expect(h.dispatch('', request)).resolves.toMatchObject({ value: 'accepted' });
    expect(h.next).toHaveBeenCalledOnce();
    expect(h.ensure).toHaveBeenCalledTimes(2);
});

it.each(['write', 'edit', 'write_file', 'edit_file'])('checks the original %s behind two host aliases', async name => {
    const h = await setup();
    const { definition } = prefixed(name);
    const nested = Object.freeze({ ...definition, name: `local_${definition.name}`, origin: definition });
    const call = (path: string) => h.dispatch('', { name: nested.name, definition: nested, arguments: Object.freeze({ file_path: path }) });
    await expect(call('../locked/source')).rejects.toThrow('read-only');
    h.unchanged();
    await expect(call('first')).resolves.toMatchObject({ value: 'accepted' });
    expect(h.ensure).toHaveBeenCalledTimes(2);
});

it.each([move('source', '../locked/new'), move('../locked/source', 'new')])('checks both ends of a prefixed move: %s', async operation => {
    const h = await setup();
    const input = patch(`*** Add File: first\n+x\n${operation}`);
    await expect(h.dispatch(input, prefixed('apply_patch'))).rejects.toThrow('read-only');
    h.unchanged();
});

it('does not infer a write from a similar name without a file tool origin', async () => {
    const h = await setup();
    const other = prefixed('preview_apply_patch');
    await expect(h.dispatch('invalid', other)).resolves.toMatchObject({ value: 'accepted' });
    const name = 'remote_apply_patch';
    const definition = { ...other.definition.origin, name };
    await expect(h.dispatch('invalid', { name, definition })).resolves.toMatchObject({ value: 'accepted' });
    expect(h.ensure).not.toHaveBeenCalled();
});

it('resolves addir paths against the live cwd but keeps workspace ownership and aliases across directory changes', async () => {
    const h = await setup(false);
    const service = h.ctx['dsh-workspace-manager'];
    const exec = {
        callId: 'add' as ToolCallId, rootCallId: 'add' as ToolCallId, token: Symbol('add') as ToolExecutionToken,
        agent: h.agent, signal: h.signal, name: 'addir_add', arguments: {}, deferContext() {}, concludeTurn() {}
    };
    await h.ctx.workingDirectory.set(h.agent, h.worktree);
    mkdirSync(join(h.worktree, 'docs'));
    await createAddTool(service).execute({ path: 'docs', alias: 'ref', readOnly: true }, exec);
    const list = createListTool(service);
    const dirs = await list.execute({}, exec);
    expect(dirs).toEqual([
        expect.objectContaining({ source: 'primary', path: h.cwd }),
        expect.objectContaining({ alias: 'ref', path: join(h.worktree, 'docs'), readOnly: true })
    ]);
    for (const path of ['[ref]/file', 'ref:file']) {
        expect(service.resolvePath(path, h.agent.session.id)).toBe(join(h.worktree, 'docs', 'file'));
    }
    await expect(h.dispatch('', { name: 'write', arguments: { file_path: 'docs/file' } })).rejects.toThrow('read-only');
    await h.ctx.workingDirectory.set(h.agent, h.cwd);
    await expect(h.dispatch('', { name: 'write', arguments: { file_path: 'docs/file' } })).resolves.toMatchObject({ value: 'accepted' });
    expect(await list.execute({}, exec)).toEqual(dirs);
    expect(await createRemoveTool(service).execute({ pathOrAlias: 'ref' }, exec)).toBe(true);
    expect(await list.execute({}, exec)).toHaveLength(1);
});

it('keeps tools, context and write restrictions with the session owner, not a shared main folder or a display title', async () => {
    const h = await setup(false);
    const { directories, sessions } = h.ownership;
    directories.set('two', [h.cwd, h.locked]);
    sessions.set('other', 'two');
    const service = h.ctx['dsh-workspace-manager'];
    service.replaceWorkspaceDirectories('one', [{ path: h.locked, alias: 'first-owner', readOnly: true }]);
    service.replaceWorkspaceDirectories('two', [{ path: h.locked, alias: 'second-owner', readOnly: false }]);
    const second = service.getDirectoriesForWorkspace('two');
    const temporary = join(h.cwd, 'temp');
    mkdirSync(temporary);
    await service.add({path: temporary, alias: 'temporary', readOnly: true}, h.agent.session.id);
    await h.ctx.workingDirectory.set(h.agent, h.locked);
    const exec = {
        callId: 'list' as ToolCallId, rootCallId: 'list' as ToolCallId, token: Symbol('list') as ToolExecutionToken,
        agent: h.agent, signal: h.signal, name: 'addir_list', arguments: {}, deferContext() {}, concludeTurn() {}
    };
    const list = createListTool(service);
    const user = createUserMessage({ content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } });
    const step = (messages: UserMessage[]) => h.ctx.waterfall('agent/pre-step', {
        agent: h.agent, messages, signal: h.signal, turn: 1, step: 1, modelSelection: { provider: 'test', model: 'test' }
    }, async () => ({ kind: 'enter', messages, startsRequestSeries: true }));
    const initial = await step([user]);
    if (initial.kind !== 'enter') throw new Error('Expected workspace context');
    expect(JSON.stringify(initial.messages)).toContain('first-owner');
    expect(JSON.stringify(initial.messages)).not.toContain('second-owner');
    expect(await list.execute({}, exec)).toContainEqual(expect.objectContaining({ alias: 'first-owner', readOnly: true }));
    expect(service.list('other')).toContainEqual(expect.objectContaining({alias:'second-owner',readOnly:false}));
    const edit = () => h.dispatch('', { name: 'edit', arguments: { file_path: 'source' } });
    await expect(edit()).rejects.toThrow('read-only');
    expect(service.isReadOnly(join(h.locked,'source'), 'other')).toBe(false);
    sessions.delete('session');
    const unowned = await step(initial.messages);
    expect(JSON.stringify(unowned)).not.toContain('first-owner');
    expect(JSON.stringify(unowned)).not.toContain('second-owner');
    expect(await list.execute({}, exec)).toContainEqual(expect.objectContaining({alias:'temporary',readOnly:true}));
    expect(service.get('first-owner', 'session')).toBeUndefined();
    await expect(h.dispatch(patch(`*** Delete File: ${join(temporary, 'doc')}`))).rejects.toThrow('read-only');
    sessions.set('session', 'one');
    await expect(edit()).rejects.toThrow('read-only');
    service.replaceWorkspaceDirectories('one', []);
    await expect(edit()).resolves.toMatchObject({value:'accepted'});
    expect(service.getDirectoriesForWorkspace('two')).toEqual(second);
});

it.each(['write', 'edit', 'apply_patch'])('keeps saved protection when an extra directory becomes primary: %s', async name => {
    const h = await setup(false);
    const { directories, registry } = h.ownership;
    directories.set('one', [h.cwd, h.locked]);
    const links = new WorkspaceLinks(new AddirStorage(), () => registry);
    const {revision} = await links.permissions('one', true);
    await links.permissions('one', true, {revision, folders:[{path:h.locked,readOnly:true}]});
    const service = h.ctx['dsh-workspace-manager'];
    await h.ctx.workingDirectory.set(h.agent, h.locked);
    const call = () => name === 'apply_patch' ? h.dispatch(patch('*** Delete File: source')) : h.dispatch('', { name, arguments: { file_path:'source' } });
    await expect(call()).rejects.toThrow('read-only');
    directories.set('one', [h.locked, h.cwd]);
    expect(service.list('session').filter(dir => dir.path === h.locked)).toMatchObject([{source:'primary',readOnly:true}]);
    expect(service.isReadOnly(join(h.locked, 'source'), 'other')).toBe(true);
    await expect(call()).rejects.toThrow('read-only');
    directories.set('one', [h.cwd]);
    expect(service.get(h.locked,'session')).toBeUndefined();
    await expect(call()).rejects.toThrow('read-only');
    h.unchanged();
});

it('does not lift global restrictions when an unowned session changes cwd or unlinks an alias', async () => {
    const h = await setup();
    h.ownership.sessions.clear();
    const service = h.ctx['dsh-workspace-manager'];
    await service.remove(h.locked, h.agent.session.id);
    await h.ctx.workingDirectory.set(h.agent, h.locked);
    await expect(h.dispatch(patch('*** Delete File: source'))).rejects.toThrow('read-only');
    h.unchanged();
});

it.each([{}, { file_path: 42 }, { path: '  ' }, { target: 'bad\0path' }])('refuses an unverified write target %j', async args => {
    const h = await setup();
    await expect(h.dispatch('', { name: 'write', arguments: args })).rejects.toThrow('invalid file path');
    h.unchanged();
});

it.each([
    ['apply_patch', true], ['apply_patch', false], ['write', true], ['edit', false]
] as const)('rechecks %s after the active directory disappears (original available: %s)', async (name, available) => {
    const h = await setup();
    const temporary = join(h.root, 'temporary');
    mkdirSync(temporary);
    await h.ctx.workingDirectory.set(h.agent, temporary);
    rmSync(temporary, { recursive: true });
    if (available) symlinkSync(h.locked, join(h.cwd, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    else rmSync(h.cwd, { recursive: true });
    const request = name === 'apply_patch'
        ? h.dispatch(patch('*** Add File: link/new\n+x'))
        : h.dispatch('', { name, arguments: { file_path: 'link/new' } });
    if (available) {
        await expect(request).rejects.toThrow('read-only');
        expect(h.ctx.workingDirectory.get(h.agent.session)).toBe(h.cwd);
    } else await expect(request).rejects.toMatchObject({ code: 'WORKING_DIRECTORY_UNAVAILABLE' });
    expect(h.next).not.toHaveBeenCalled();
    expect(existsSync(join(h.locked, 'new'))).toBe(false);
});

it.each([
    ['write', 'fs/write-intent'], ['edit', 'fs/edit-intent'], ['apply_patch', 'fs/delete-intent'], ['apply_patch', 'fs/write-intent']
] as const)('rechecks %s on %s if the active tree vanishes during approval', async (name, event) => {
    const h = await setup();
    const temporary = join(h.root, 'pending');
    mkdirSync(temporary);
    await h.ctx.workingDirectory.set(h.agent, temporary);
    symlinkSync(h.locked, join(h.cwd, 'protected'), process.platform === 'win32' ? 'junction' : 'dir');
    const path = 'protected/source';
    const last = event === 'fs/delete-intent' ? `*** Delete File: ${path}` : move('source', path);
    const input = patch(`*** Add File: first\n+new\n${last}`);
    const request = name === 'apply_patch' ? { name } : { name, arguments: { file_path: path } };
    const call = h.dispatch(input, request, async exec => {
        rmSync(temporary, { recursive: true });
        const cwd = await h.ctx.workingDirectory.ensure(h.agent, h.signal);
        expect(cwd).toBe(h.cwd);
        if (name === 'apply_patch') {
            const first = await h.ctx.fs.resolve('first', { cwd });
            const intent = await h.ctx.waterfall('fs/write-intent', first, exec, () => undefined);
            await h.ctx.fs.writeText(first, 'new', intent);
        }
        const actual = await h.ctx.fs.resolve(path, { cwd });
        await h.ctx.waterfall(event, actual, exec, () => undefined);
    });
    await expect(call).rejects.toThrow('read-only');
    expect(h.ensure).toHaveBeenCalledTimes(2);
    expect(h.next).not.toHaveBeenCalled();
    expect(existsSync(join(h.cwd, 'first'))).toBe(false);
    expect(readFileSync(join(h.locked, 'source'), 'utf8')).toBe('old\n');
});

it.each([
    ['write', 'fs/write-intent'], ['edit', 'fs/edit-intent'], ['write_file', 'fs/write-intent'], ['edit_file', 'fs/edit-intent']
] as const)('blocks %s if the first read-only link appears during escalation', async (name, event) => {
    const h = await setup(false);
    const path = '../locked/source';
    const request = { ...prefixed(name), arguments: { file_path: path } };
    const call = h.dispatch('', request, async exec => {
        await h.ctx['dsh-workspace-manager'].add({ path: h.locked, readOnly: true }, h.agent.session.id);
        const target = await h.ctx.fs.resolve(path, { cwd: h.cwd });
        await h.ctx.waterfall(event, target, exec, () => undefined);
        await h.ctx.fs.writeText(target, 'changed');
    });
    await expect(call).rejects.toThrow('read-only');
    h.unchanged();
});

it.each([
    [false, move('source', '../tree/new')], [true, move('../tree/source', 'new')], [true, '*** Delete File: ../tree/source']
] as const)('rechecks the entire patch before its first write when saved restrictions change (existing roots: %s): %s', async (existing, last) => {
    const h = await setup(existing);
    const storage = new AddirStorage();
    const saved = { path: h.worktree, alias: 'tree', readOnly: false, addedAt: 1 };
    storage.addDirectory('one', saved);
    const input = patch(`*** Add File: first\n+new\n${last}`);
    const call = h.dispatch(input, prefixed('apply_patch'), async exec => {
        storage.addDirectory('one', { ...saved, readOnly: true });
        const first = await h.ctx.fs.resolve('first', { cwd: h.cwd });
        const intent = await h.ctx.waterfall('fs/write-intent', first, exec, () => undefined);
        await h.ctx.fs.writeText(first, 'new', intent);
    });
    await expect(call).rejects.toThrow('read-only');
    h.unchanged();
});

it('refuses the first delete intent on broken storage and accepts a new call after recovery', async () => {
    const h = await setup(false);
    const storage = new AddirStorage();
    storage.save({ workspaces: {} });
    const input = patch('*** Delete File: source');
    const target = await h.ctx.fs.resolve('source', { cwd: h.cwd });
    const check = async (exec: ToolDispatchExecution) => {
        await h.ctx.waterfall('fs/delete-intent', target, exec, () => undefined);
    };
    const call = h.dispatch(input, {}, async exec => {
        writeFileSync(getDefaultStoragePath(), '{');
        await check(exec);
    });
    await expect(call).rejects.toThrow('workspace storage');
    h.unchanged();
    writeFileSync(getDefaultStoragePath(), '{"workspaces":{}}');
    await expect(h.dispatch(input, {}, check)).resolves.toMatchObject({ value: 'accepted' });
});

it('checks every planned target again if a restriction appears between patch preflight and commit', async () => {
    const h = await setup(false);
    const input = patch('*** Add File: first\n+new\n*** Delete File: ../locked/source');
    const first = await h.ctx.fs.resolve('first', { cwd: h.cwd });
    const last = await h.ctx.fs.resolve('source', { cwd: h.locked });
    const call = h.dispatch(input, {}, async exec => {
        const start = () => h.ctx.waterfall('fs/write-intent', first, exec, () => undefined);
        await start();
        await h.ctx.waterfall('fs/delete-intent', last, exec, () => undefined);
        h.ctx['dsh-workspace-manager'].replaceWorkspaceDirectories('one', [{ path: h.locked, readOnly: true }]);
        await h.ctx.fs.writeText(first, 'new', await start());
    });
    await expect(call).rejects.toThrow('read-only');
    h.unchanged();
});

it('uses the refreshed restrictions on actual targets after the first intent', async () => {
    const h = await setup(false);
    const input = patch('*** Add File: first\n+new\n*** Delete File: source');
    const call = h.dispatch(input, {}, async exec => {
        await h.ctx['dsh-workspace-manager'].add({ path: h.locked, readOnly: true }, h.agent.session.id);
        const first = await h.ctx.fs.resolve('first', { cwd: h.cwd });
        await h.ctx.waterfall('fs/write-intent', first, exec, () => undefined);
        const actual = await h.ctx.fs.resolve('source', { cwd: h.locked });
        await h.ctx.waterfall('fs/delete-intent', actual, exec, () => undefined);
    });
    await expect(call).rejects.toThrow('read-only');
    h.unchanged();
});

it('passes the original observation policy through for allowed writes and unrelated actors', async () => {
    const h = await setup();
    const intent = { kind: 'createIfAbsent' } as const;
    const policy = vi.fn(() => intent);
    const input = patch('*** Add File: first\n+new');
    await h.dispatch(input, {}, async exec => {
        const target = await h.ctx.fs.resolve('first', { cwd: h.cwd });
        const other = await h.ctx.fs.resolve(join(h.locked, 'other'));
        expect(await h.ctx.waterfall('fs/write-intent', target, exec, policy)).toBe(intent);
        expect(await h.ctx.waterfall('fs/write-intent', other, {}, policy)).toBe(intent);
    });
    expect(policy).toHaveBeenCalledTimes(2);
    expect(h.next).toHaveBeenCalledOnce();
});

it('unlinks a saved directory only in the requesting session without lifting workspace protection', async () => {
    const h = await setup(false);
    const service = h.ctx['dsh-workspace-manager'];
    const id = h.agent.session.id;
    const saved = service.replaceWorkspaceDirectories('one', [{ path: h.locked, alias: 'saved', readOnly: true }]);
    service.setPrimary(h.cwd, id);
    service.setPrimary(h.cwd, 'other');
    expect(await service.remove('saved', id)).toBe(true);
    service.setPrimary(h.cwd, id);
    expect(service.list(id)).toHaveLength(1);
    expect(service.get('saved', id)).toBeUndefined();
    expect(await service.remove(h.locked, id)).toBe(false);
    expect(service.get('saved', 'other')).toEqual(saved[0]);
    expect(service.getDirectoriesForWorkspace('one')).toEqual(saved);
    expect(service.isReadOnly(join(h.locked, 'source'), id)).toBe(true);
    await expect(h.dispatch(patch('*** Delete File: ../locked/source'))).rejects.toThrow('read-only');
    h.unchanged();
    expect(await service.add({ path: h.locked }, id)).toEqual(saved[0]);
    expect(await service.remove(h.locked, id)).toBe(true);
    service.setPrimary(h.worktree, id);
    service.setPrimary(h.cwd, id);
    expect(service.get('saved', id)).toEqual(saved[0]);
});

it('does not redirect an unlinked alias to another saved directory', async () => {
    const h = await setup(false);
    const service = h.ctx['dsh-workspace-manager'];
    const id = h.agent.session.id;
    service.setPrimary(h.cwd, id);
    const local = join(h.cwd, 'local');
    mkdirSync(local);
    await service.add({ path: local, alias: 'docs' }, id);
    service.replaceWorkspaceDirectories('one', [{ path: h.locked, alias: 'docs' }, { path: h.worktree, alias: 'docs-1' }]);
    expect(service.get('docs-1', id)?.path).toBe(h.locked);
    expect(await service.remove('docs-1', id)).toBe(true);
    expect(service.get('docs-1', id)).toBeUndefined();
    expect(service.get('docs-1-1', id)?.path).toBe(h.worktree);
    service.setPrimary(h.cwd, 'other');
    expect(await service.remove('docs', 'other')).toBe(true);
    await service.add({ path: local, alias: 'docs' }, 'other');
    expect(service.get('docs-1', 'other')?.path).toBe(h.worktree);
});

it('allows a fresh profile and keeps the chat running without unverified context on first load failure', async () => {
    const h = await setup(false);
    await expect(h.dispatch(patch('*** Add File: first\n+new'))).resolves.toMatchObject({ value: 'accepted' });
    const file = getDefaultStoragePath();
    expect(existsSync(file)).toBe(false);
    await h.ctx['dsh-workspace-manager'].add({ path: h.locked, readOnly: true }, h.agent.session.id);
    const user = createUserMessage({ content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } });
    const step = (number: number, messages: UserMessage[]) => h.ctx.waterfall('agent/pre-step', {
        agent: h.agent, messages, signal: h.signal, turn: 1, step: number, modelSelection: { provider: 'test', model: 'test' }
    }, async () => ({ kind: 'enter', messages, startsRequestSeries: true }));
    const initial = await step(1, [user]);
    if (initial.kind !== 'enter') throw new Error('Expected workspace context');
    expect(initial.messages[0]?.source.kind).toBe('workspace-directories');
    new AddirStorage().save({ workspaces: {} });
    writeFileSync(file, '{');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(step(2, initial.messages)).resolves.toEqual({ kind: 'enter', messages: [user], startsRequestSeries: true });
    expect(log).toHaveBeenCalledOnce();
    await expect(h.dispatch(patch('*** Delete File: source'))).rejects.toThrow('workspace storage');
    expect(h.next).toHaveBeenCalledOnce();
    writeFileSync(file, '{"workspaces":{}}');
    await expect(step(3, [user])).resolves.toMatchObject({ messages: [{ source: { kind: 'workspace-directories' } }, user] });
    await expect(h.dispatch(patch('*** Delete File: source'))).resolves.toMatchObject({ value: 'accepted' });
});

it.each(['missing', 'unreadable', 'broken JSON', 'null', 'array', 'invalid list', 'invalid entry', 'relative path', 'noncanonical key'] as const)(
    'blocks writes and storage replacement on %s and recovers in the same session', async failure => {
        const h = await setup(false);
        const service = h.ctx['dsh-workspace-manager'];
        const id = h.agent.session.id;
        service.setPrimary(h.cwd, id);
        await service.add({ path: h.worktree, alias: 'temporary', readOnly: true }, id);
        const storage = new AddirStorage();
        const file = getDefaultStoragePath();
        const saved = { path: h.locked, alias: 'saved', readOnly: true, addedAt: 1 };
        storage.addDirectory('one', saved);
        const edit = () => h.dispatch('', { name: 'edit', arguments: { file_path: '../locked/source' } });
        await expect(edit()).rejects.toThrow('read-only');
        const valid = readFileSync(file, 'utf8');
        const invalid = {
            'broken JSON': '{', null: '{"workspaces":null}', array: '{"workspaces":[]}',
            'noncanonical key': JSON.stringify({ workspaces: { [`${h.cwd}/`]: [saved] } }),
            'invalid list': JSON.stringify({ workspaces: { [h.cwd]: null } }),
            'invalid entry': JSON.stringify({ workspaces: { [h.cwd]: [{ ...saved, readOnly: null }] } }),
            'relative path': JSON.stringify({ workspaces: { [h.cwd]: [{ ...saved, path: 'relative' }] } })
        };
        if (failure === 'missing' || failure === 'unreadable') {
            rmSync(file);
            if (failure === 'unreadable') {
                mkdirSync(file);
                writeFileSync(join(file, 'marker'), 'keep');
            }
        } else {
            writeFileSync(file, invalid[failure]);
        }
        await expect(edit()).rejects.toThrow('workspace storage');
        await expect(h.dispatch(patch('*** Add File: first\n+x\n*** Delete File: ../locked/source'))).rejects.toThrow('workspace storage');
        expect(() => service.replaceWorkspaceDirectories('one', [])).toThrow('workspace storage');
        h.unchanged();
        if (failure === 'unreadable') {
            expect(readdirSync(file)).toEqual(['marker']);
            expect(readFileSync(join(file, 'marker'), 'utf8')).toBe('keep');
            rmSync(file, { recursive: true });
        } else if (failure === 'missing') expect(existsSync(file)).toBe(false);
        else expect(readFileSync(file, 'utf8')).toBe(invalid[failure]);

        writeFileSync(file, valid);
        await expect(edit()).rejects.toThrow('read-only');
        storage.removeDirectory('one', 'saved');
        await expect(edit()).resolves.toMatchObject({ value: 'accepted' });
        expect(service.get('temporary', id)?.readOnly).toBe(true);
    }
);

it('does not drop protections for a differently cased key of the same workspace', async () => {
    const h = await setup(false);
    const storage = new AddirStorage();
    const saved = { path: h.locked, alias: 'saved', readOnly: true, addedAt: 1 };
    storage.addDirectory('one', saved);
    const input = patch('*** Delete File: ../locked/source');
    await expect(h.dispatch(input)).rejects.toThrow('read-only');
    const alternate = join(h.root, 'MAIN');
    writeFileSync(getDefaultStoragePath(), JSON.stringify({ workspaces: { [alternate]: [saved] } }));
    if (existsSync(alternate)) {
        await expect(h.dispatch(input)).rejects.toThrow('workspace storage');
        h.unchanged();
    } else {
        mkdirSync(alternate);
        // Неизвестный владелец не снимает запрет даже на файловой системе с разным регистром.
        await expect(h.dispatch(input)).rejects.toThrow('read-only');
    }
});

it('refreshes saved protections after a directory returns without dropping session links', async () => {
    const h = await setup(false);
    const service = h.ctx['dsh-workspace-manager'];
    const id = h.agent.session.id;
    const storage = new AddirStorage();
    const restored = join(h.root, 'restored');
    const saved = { path: restored, alias: 'saved', addedAt: 1, readOnly: true };
    storage.addDirectory('one', saved);
    service.setPrimary(h.cwd, id);
    await service.add({ path: h.locked, alias: 'temp', readOnly: true }, id);
    mkdirSync(restored);
    const input = patch('*** Add File: ../restored/new\n+x');
    await expect(h.dispatch(input)).rejects.toThrow('read-only');
    expect(h.next).not.toHaveBeenCalled();
    storage.addDirectory('one', { ...saved, readOnly: false });
    await expect(h.dispatch(input)).resolves.toMatchObject({ value: 'accepted' });
    storage.addDirectory('one', saved);
    await expect(h.dispatch(input)).rejects.toThrow('read-only');
    expect(service.get('temp', id)?.readOnly).toBe(true);
    expect(service.get('temp', 'other')).toBeUndefined();
    service.replaceWorkspaceDirectories('one', []);
    await expect(h.dispatch(patch('*** Delete File: ../locked/source'))).rejects.toThrow('read-only');
    expect(service.get('saved', id)).toBeUndefined();
    expect(h.next).toHaveBeenCalledOnce();
});

it('rejects missing input and an unresolved final destination', async () => {
    const h = await setup();
    await expect(h.dispatch('', { arguments: { input: 42 } })).rejects.toThrow('input');
    const resolve = h.ctx.fs.resolve.bind(h.ctx.fs);
    vi.spyOn(h.ctx.fs,'resolve').mockImplementation(async (path, opts) => {
        if (path === 'unresolved') throw new Error('unavailable');
        return resolve(path,opts);
    });
    await expect(h.dispatch(patch(`*** Add File: first\n+x\n${move('source','unresolved')}`))).rejects.toThrow('unavailable');
    h.unchanged();
});

it('keeps a project writable inside a protected parent but still protects a nested read-only link', async () => {
    const h = await setup();
    const service = h.ctx['dsh-workspace-manager'];
    service.setPrimary(h.cwd, h.agent.session.id);
    const nested = join(h.cwd,'nested');
    mkdirSync(nested);
    for (const path of [h.root,nested]) await service.add({path,readOnly:true}, h.agent.session.id);
    await expect(h.dispatch(patch('*** Delete File: nested/file'))).rejects.toThrow('read-only');
    await expect(h.dispatch(patch('*** Add File: ../tree/new\n+x'))).rejects.toThrow('read-only');
    expect(h.next).not.toHaveBeenCalled();
    const resolve = vi.spyOn(h.ctx.fs, 'resolve');
    const input = patch(`*** Add File: first\n+new\n${move('source','moved')}`);
    await expect(h.dispatch(input)).resolves.toMatchObject({value:'accepted'});
    expect(resolve.mock.calls.slice(-3).map(([path]) => path)).toEqual(['first','source','moved']);
    expect(h.next).toHaveBeenCalledOnce();
    expect(existsSync(join(h.cwd,'first'))).toBe(true);
});

it.each([[true, false], [false, false], [true, true], [false, true]] as const)(
    'uses only the selected RC1 host resolver for every remote path (protected: %s, prefixed: %s)', async (protectedLinks, alias) => {
    const h = await setup(protectedLinks);
    const local = vi.spyOn(h.ctx.fs, 'resolve');
    const run = vi.fn(async (handle: string, request: {op:string;path:string;cwd:string}, options: {signal: AbortSignal}) => {
        expect(handle).toBe(remote.id);
        expect(request.op).toBe('resolve');
        expect(request.cwd).toBe(remote.cwd);
        expect(options.signal).toBe(h.signal);
        const real = `/remote/project/${request.path}`;
        return {display:real,real};
    });
    h.ctx.provide('execHosts', {handle: (id:string)=>id, define:()=>run, limits:{maxMessageBytes:1048576}});
    const call = h.dispatch(patch(`*** Add File: first\n+x\n${move('~/source','new')}`), {
        host: remote, ...(alias ? prefixed('apply_patch') : {})
    });
    if (protectedLinks) {
        await expect(call).rejects.toThrow('cannot map');
        h.unchanged();
    } else await expect(call).resolves.toMatchObject({value:'accepted'});
    expect(run.mock.calls.map(([,request])=>request.path)).toEqual(['first','~/source','new']);
    expect(local).not.toHaveBeenCalled();
    expect(h.ensure).not.toHaveBeenCalled();
});

it('rejects the whole patch when the filesystem cannot map a protected root', async () => {
    const h = await setup();
    vi.spyOn(h.ctx.fs, 'processPathFromHostPath').mockReturnValue(undefined);
    await expect(h.dispatch(patch('*** Add File: first\n+new'))).rejects.toThrow('cannot map');
    h.unchanged();
});

it('does not retry a prefixed move locally when the remote destination is unresolved', async () => {
    const h = await setup(false);
    const local = vi.spyOn(h.ctx.fs, 'resolve');
    const run = vi.fn(async (_id: string, request: { path: string }) => {
        if (request.path === 'destination') throw new Error('unresolved destination');
        return { display: '/remote/source', real: '/remote/source' };
    });
    h.ctx.provide('execHosts', { handle: (id: string) => id, define: () => run, limits: { maxMessageBytes: 1048576 } });
    const call = h.dispatch(patch(move('source', 'destination')), { ...prefixed('apply_patch'), host: remote });
    await expect(call).rejects.toThrow('unresolved destination');
    expect(run.mock.calls.map(([, request]) => request.path)).toEqual(['source', 'destination']);
    expect(local).not.toHaveBeenCalled();
    expect(h.ensure).not.toHaveBeenCalled();
    h.unchanged();
});

it('rejects a remote intent when a new protected link cannot be mapped after escalation', async () => {
    const h = await setup(false);
    const local = vi.spyOn(h.ctx.fs, 'resolve');
    const real = '/remote/project/file';
    const run = vi.fn(async () => ({ display: real, real }));
    h.ctx.provide('execHosts', { handle: (id: string) => id, define: () => run, limits: { maxMessageBytes: 1048576 } });
    const request = { ...prefixed('write'), host: remote, arguments: { file_path: 'file' } };
    const call = h.dispatch('', request, async exec => {
        h.ctx['dsh-workspace-manager'].replaceWorkspaceDirectories('one', [{ path: h.locked, readOnly: true }]);
        const target = { targetKey: 'remote-file' as FsTargetKey, displayPath: real };
        await h.ctx.waterfall('fs/write-intent', target, exec, () => undefined);
    });
    await expect(call).rejects.toThrow('cannot map');
    expect(local).not.toHaveBeenCalled();
    h.unchanged();
});

it('never falls back to the local filesystem for an unavailable host', async () => {
    const h = await setup();
    await expect(h.dispatch(patch('*** Delete File: source'),{host:remote})).rejects.toThrow('execution host unavailable');
    h.unchanged();
});

it('leaves validation to DSH when protection is explicitly off', async () => {
    const h = await setup(true,false);
    await expect(h.dispatch('invalid')).resolves.toMatchObject({value:'accepted'});
    expect(h.ensure).not.toHaveBeenCalled();
});
