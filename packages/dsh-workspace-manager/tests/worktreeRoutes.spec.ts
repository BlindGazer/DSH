import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { ConnectionAuthentication, HostConnectionService } from '@deepseek-ai/dsh-client-connection';
import { expect, it, onTestFinished, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { registerWorktreeRoutes } from '../src/host/api/worktreeRoutes.ts';
import { resolveConfig } from '../src/host/config.ts';
import { AddirStorage } from '../src/host/services/AddirStorage.ts';
import { WorkspaceDirectoriesServiceImpl } from '../src/host/services/WorkspaceDirectoriesService.ts';
import type { WorkspaceDirectoriesService } from '../src/shared/models/WorkspaceDirectories.ts';
import type { WorktreeInspection } from '../src/shared/models/Worktree.ts';
import { testRegistry } from './migration/registry.ts';

async function setup() {
    const root = realpathSync.native(mkdtempSync(join(testTempDir(), 'worktree-routes-')));
    const ctx = new Context();
    onTestFinished(async () => {
        await ctx.fiber.dispose();
        rmSync(root, { recursive: true, force: true });
    });
    const repo = join(root, 'repo');
    const other = join(root, 'other');
    mkdirSync(repo);
    mkdirSync(other);
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], {
        encoding: 'utf8',
        env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/i.test(key))), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    }).trim();
    git('init', '-q', '-b', 'main');
    git('commit', '--allow-empty', '-qm', 'fixture');
    const service = {
        listForWrite: vi.fn<WorkspaceDirectoriesService['listForWrite']>().mockReturnValue([]),
        getDirectoriesForWorkspace: vi.fn<WorkspaceDirectoriesService['getDirectoriesForWorkspace']>().mockReturnValue([])
    };
    const { registry: source, directories } = testRegistry(repo);
    directories.set('two', [repo]);
    const mainDirectory = vi.spyOn(source.environments, 'mainDirectory');
    const registry = { ...source, delete: vi.fn(async (id: string) => directories.delete(id)) };
    ctx.provide('workspaceRegistry', registry);
    const authentication = new ConnectionAuthentication(ctx);
    const connection = new HostConnectionService(ctx, []);
    await registerWorktreeRoutes(ctx, service).await();
    const dispatch = connection.createSharedFetchHandler('/api');
    const controller = new AbortController();
    const send = (action: string, body: Record<string, string | boolean | { readonly mode: string }>, contentType = 'application/json', peer = connection.browserPeer) => {
        return dispatch.fetch(new Request(`http://localhost/api/dsh-workspace-worktree/${action}`, {
            signal: controller.signal,
            method: 'POST', headers: { 'Content-Type': contentType }, body: JSON.stringify({ workspaceId: 'one', ...body })
        }), peer);
    };
    const inspect = async () => {
        const response = await send('inspect', { workspacePath: other });
        expect(response.status).toBe(200);
        const { repository }: { repository: WorktreeInspection } = await response.json();
        expect(repository.defaultBasePath).toBe(join(repo, '.worktrees'));
        expect(repository.targetToken).toBeTruthy();
        return repository.targetToken;
    };
    const selection = { mode: 'new', branch: 'topic', sourceBranch: 'main', basePath: join(repo, '.worktrees'), folderName: 'topic' };
    return { repo, other, directories, registry, authentication, connection, controller, selection, mainDirectory, inspect, send, git, service };
}

it('creates and opens a checkout only from a matching inspection of the registered environment', async () => {
    const { repo, other, selection, mainDirectory, inspect, send } = await setup();
    expect((await send('prepare', { selection }, 'text/plain')).status).toBe(415);
    expect((await send('prepare', { workspaceId: 'unknown', workspacePath: repo, selection })).status).toBe(404);
    expect((await send('prepare', { selection: { mode: 'new' } })).status).toBe(400);
    expect((await send('prepare', { selection })).status).toBe(409);
    const targetToken = await inspect();
    expect(mainDirectory).toHaveBeenCalledWith('env:one');
    expect((await send('prepare', { workspaceId: 'two', targetToken, selection })).status).toBe(409);
    expect(existsSync(selection.basePath)).toBe(false);
    const path = join(selection.basePath, selection.folderName);
    expect(await (await send('prepare', { workspacePath: other, selection, targetToken })).json()).toEqual({ ok: true, path });
    const open = { mode: 'open', path };
    expect((await send('prepare', { selection: open, targetToken })).status).toBe(409);
    expect(await (await send('prepare', { selection: open, targetToken: await inspect() })).json()).toEqual({ ok: true, path });
});

it('refuses stale create and delete requests even after a second inspection', async () => {
    const { repo, other, directories, registry, selection, inspect, send, git } = await setup();
    const path = join(other, 'linked');
    git('worktree', 'add', '-q', '-b', 'linked', path);
    const targetToken = await inspect();
    directories.set('one', [other]);
    const deletion = { worktreePath: path, expectedBranch: 'linked', targetToken };
    expect((await send('prepare', { selection, targetToken })).status).toBe(409);
    expect((await send('delete', deletion)).status).toBe(409);
    directories.set('one', [repo]);
    vi.spyOn(registry, 'get').mockReturnValue({ id: 'one', defaultEnvironmentId: 'env:two' });
    await inspect();
    expect((await send('prepare', { selection, targetToken })).status).toBe(409);
    expect((await send('delete', deletion)).status).toBe(409);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(existsSync(selection.basePath)).toBe(false);
    expect(git('branch', '--list', 'topic')).toBe('');
});

it('rejects unavailable roots, replaced directories and a redirected default destination before touching Git', async () => {
    const { repo, other, directories, selection, inspect, send, git } = await setup();
    const targetToken = await inspect();
    directories.set('one', [join(other, 'missing')]);
    expect((await send('prepare', { selection, targetToken })).status).toBe(404);
    directories.set('one', [repo]);
    const saved = join(other, 'saved');
    renameSync(repo, saved);
    mkdirSync(repo);
    expect((await send('prepare', { selection, targetToken })).status).toBe(409);
    rmSync(repo, { recursive: true });
    renameSync(saved, repo);
    symlinkSync(other, selection.basePath, 'junction');
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'invalidBasePath' });
    expect(existsSync(join(other, 'topic'))).toBe(false);
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(git('branch', '--list', 'topic')).toBe('');
});

it('rechecks protection by workspace id and the live environment after asynchronous Git checks', async () => {
    const { repo, other, service, selection, inspect, send, mainDirectory } = await setup();
    const targetToken = await inspect();
    const directories = service.getDirectoriesForWorkspace.mockReturnValue([
        { path: selection.basePath, alias: 'protected', readOnly: true, addedAt: 0, source: 'dynamic' }
    ]);
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'readOnly' });
    expect(directories).toHaveBeenCalledWith('one');
    directories.mockImplementationOnce(() => { throw new Error('Unavailable protection'); });
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'readOnly' });
    directories.mockReturnValue([]);
    mainDirectory.mockReturnValueOnce(repo).mockReturnValueOnce(repo).mockReturnValue(other);
    expect(await (await send('prepare', { selection, targetToken })).json()).toEqual({ ok: false, code: 'worktreeChanged' });
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(existsSync(selection.basePath)).toBe(false);
});

async function linkedWorktree() {
    const fixture = await setup();
    const path = join(fixture.other, 'linked');
    fixture.git('worktree', 'add', '-q', '-b', 'linked', path);
    const deletion = async () => ({ worktreePath: path, expectedBranch: 'linked', targetToken: await fixture.inspect() });
    return { ...fixture, path, deletion };
}

it.each([false, true])('removes only the confirmed registration after Git (registered: %s)', async registered => {
    const { directories, registry, path, deletion, send, service, git } = await linkedWorktree();
    if (registered) directories.set('linked', [path]);
    const lookup = vi.spyOn(registry, 'findByMainDirectory');
    const response = await send('delete', { ...await deletion(), ownerId: 'one' });
    expect(await response.json()).toEqual({ ok: true, result: { worktreeRemoved: true, branchDeleted: false, warnings: [] } });
    expect(lookup).toHaveBeenCalledExactlyOnceWith(path);
    expect(existsSync(path)).toBe(false);
    expect(git('branch', '--list', 'linked')).toBe('linked');
    if (registered) {
        expect(registry.delete).toHaveBeenCalledExactlyOnceWith('linked');
        expect(service.getDirectoriesForWorkspace).toHaveBeenCalledWith('linked');
    } else {
        expect(registry.delete).not.toHaveBeenCalled();
        expect(service.getDirectoriesForWorkspace.mock.calls.every(([id]) => id === 'one')).toBe(true);
    }
    expect([...directories.keys()]).toEqual(['one', 'two']);
});

it('denies a guest with a valid selection and stops an aborted request before Git or registry changes', async () => {
    const { registry, directories, path, deletion, send, authentication, connection, controller } = await linkedWorktree();
    directories.set('linked', [path]);
    const input = await deletion();
    const guest = connection.createPeer({ principal: { kind: 'workspaceGuest' } });
    const lookup = vi.spyOn(registry, 'findByMainDirectory');
    const request = new Request('http://localhost/api/dsh-workspace-worktree/delete', {
        method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json' }, body: JSON.stringify(input)
    });
    expect(connection.admit(request)).toEqual({ rejection: 401 });
    authentication.register({ authenticate: () => guest });
    const admitted = connection.admit(request);
    if (!('peer' in admitted)) throw new Error('Expected authenticated guest');
    expect((await send('delete', input, 'application/json', admitted.peer)).status).toBe(403);
    expect(lookup).not.toHaveBeenCalled();
    lookup.mockImplementationOnce(async () => {
        controller.abort();
        return [{ id: 'linked', defaultEnvironmentId: 'env:linked' }];
    });
    expect(await (await send('delete', input)).json()).toEqual({ ok: false, code: 'accessDenied' });
    expect(existsSync(path)).toBe(true);
    expect(registry.delete).not.toHaveBeenCalled();
});

it.each(['two owners', 'additional resource', 'nested folder', 'new owner', 'missing environment', 'lookup failed'])('preserves Git and all registrations on conflict: %s', async conflict => {
    const { registry, directories, path, deletion, send, other, git } = await linkedWorktree();
    directories.set('linked', [path]);
    if (conflict === 'two owners') directories.set('duplicate', [path]);
    if (conflict === 'additional resource') directories.set('another', [other, path]);
    if (conflict === 'nested folder') directories.set('another', [join(path, 'nested')]);
    const input = await deletion();
    if (conflict === 'new owner') {
        directories.delete('linked');
        directories.set('replacement', [path]);
    }
    if (conflict === 'missing environment') directories.set('another', []);
    if (conflict === 'lookup failed') vi.spyOn(registry, 'findByMainDirectory').mockRejectedValue(new Error('Missing directory'));
    const before = [...directories.entries()];
    const response = await send('delete', { ...input, deleteBranch: true, mergeInto: 'main' });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ ok: false, code: 'ownershipConflict' });
    expect(existsSync(path)).toBe(true);
    expect(git('branch', '--list', 'linked')).toContain('linked');
    expect(registry.delete).not.toHaveBeenCalled();
    expect([...directories.entries()]).toEqual(before);
});

it('preserves an unregistered tree with a nested legacy write restriction and refuses unverified owner protection', async () => {
    const { repo, registry, directories, path, deletion, send, service } = await linkedWorktree();
    const storage = new AddirStorage(':memory:');
    const legacy = new WorkspaceDirectoriesServiceImpl(resolveConfig(), repo, storage, () => registry);
    storage.save({ workspaces: { [repo]: [{ path: join(path, 'protected'), alias: 'keep', readOnly: true, addedAt: 1 }] } });
    service.listForWrite.mockImplementation(() => legacy.listForWrite());
    expect(await (await send('delete', await deletion())).json()).toEqual({ ok: false, code: 'readOnly' });
    directories.set('linked', [path]);
    service.listForWrite.mockReturnValue([]);
    service.getDirectoriesForWorkspace.mockImplementation(id => {
        if (id === 'linked') throw new Error('Unavailable restrictions');
        return [];
    });
    expect(await (await send('delete', await deletion())).json()).toEqual({ ok: false, code: 'readOnly' });
    expect(existsSync(path)).toBe(true);
    expect(registry.delete).not.toHaveBeenCalled();
});

it('rechecks ownership before Git mutates the tree, not just when the request arrives', async () => {
    const { registry, directories, path, other, deletion, send, service } = await linkedWorktree();
    directories.set('linked', [path]);
    const input = await deletion();
    service.getDirectoriesForWorkspace.mockImplementation(id => {
        if (id === 'linked') directories.set('other', [other, path]);
        return [];
    });
    expect(await (await send('delete', input)).json()).toEqual({ ok: false, code: 'ownershipConflict' });
    expect(existsSync(path)).toBe(true);
    expect(registry.delete).not.toHaveBeenCalled();
});

it.each(['changed owner', 'changed environment', 'another resource', 'recreated folder', 'delete failed'])('warns without deleting a replacement registration after Git: %s', async change => {
    const { registry, directories, path, other, deletion, send } = await linkedWorktree();
    directories.set('linked', [path]);
    const input = await deletion();
    const list = registry.list;
    vi.spyOn(registry, 'list').mockImplementation(() => {
        if (!existsSync(path)) {
            if (change === 'changed owner') directories.set('linked', [other]);
            if (change === 'changed environment') directories.set('linked', [path, other]);
            if (change === 'another resource') directories.set('another', [other, path]);
            if (change === 'recreated folder') mkdirSync(path);
        }
        return list();
    });
    if (change === 'delete failed') registry.delete.mockRejectedValueOnce(new Error('Registry unavailable'));
    const response = await send('delete', input);
    expect(await response.json()).toEqual({ ok: true, result: { worktreeRemoved: true, branchDeleted: false, warnings: ['workspaceDeleteFailed'] } });
    expect(existsSync(path)).toBe(change === 'recreated folder');
    expect(directories.has('linked')).toBe(true);
    if (change !== 'delete failed') expect(registry.delete).not.toHaveBeenCalled();
});
