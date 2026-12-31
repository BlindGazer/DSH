import { testRegistry } from './migration/registry.ts';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { testTempDir } from '../../test-temp.ts';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { ConnectionAuthentication, HostConnectionService, type PeerScope } from '@deepseek-ai/dsh-client-connection';
import type { ConfigEditor } from '@deepseek-ai/dsh-config-editor';
import { expect, it, onTestFinished, vi } from 'vitest';
import { registerAddirRoutes } from '../src/host/api/httpRoutes.ts';
import { registerVscodeRoutes } from '../src/host/api/vscodeRoutes.ts';
import { registerWorktreeRoutes } from '../src/host/api/worktreeRoutes.ts';
import { resolveConfig } from '../src/host/config.ts';
import { AddirStorage } from '../src/host/services/AddirStorage.ts';
import { WorkspaceDirectoriesServiceImpl } from '../src/host/services/WorkspaceDirectoriesService.ts';

declare module '@deepseek-ai/dsh-typert-protocol' {
    interface PrincipalMap {
        workspaceGuest: { readonly kind: 'workspaceGuest' };
    }
}

type ConfigEntry = Parameters<ConfigEditor['edit']>[0];
type ConfigChange = Parameters<ConfigEditor['edit']>[1];

function request(route: string, body?: object, contentType = 'application/json') {
    return new Request(`http://localhost/api/dsh-workspace-${route}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { host: 'localhost', 'content-type': contentType },
        ...(body !== undefined && { body: JSON.stringify(body) })
    });
}

async function setup() {
    const root = mkdtempSync(join(testTempDir(), 'dsh-api-test-'));
    const mainDir = join(root, 'main');
    const extDir = join(root, 'external');
    const ctx = new Context();
    onTestFinished(async () => {
        await ctx.fiber.dispose();
        rmSync(root, { recursive: true, force: true });
    });
    mkdirSync(mainDir);
    mkdirSync(extDir);
    const { registry } = testRegistry(mainDir, extDir);
    const service = new WorkspaceDirectoriesServiceImpl(resolveConfig(), mainDir, new AddirStorage(':memory:'), () => registry);
    const entry = { options: { name: './lib/index.js', id: 'dsh-workspace-manager' } } as ConfigEntry;
    Object.defineProperty(ctx.fiber, 'entry', { value: entry });
    const onVscodeChanged = vi.fn();
    const record = vi.fn();
    const registration = registerAddirRoutes(ctx, service, resolveConfig(), onVscodeChanged, { record });
    const authentication = new ConnectionAuthentication(ctx);
    const connection = new HostConnectionService(ctx, []);
    await registration.await();
    const dispatch = connection.createSharedFetchHandler('/api');
    const send = (action: string, body?: object, contentType?: string) => dispatch.fetch(request(`manager/${action}`, body, contentType), connection.browserPeer);
    return { ctx, entry, registration, service, mainDir, extDir, onVscodeChanged, record, send, authentication, connection, dispatch };
}

it('rejects anonymous and non-owner requests before parsing input or touching storage, Git, VS Code or settings', async () => {
    const { ctx, authentication, connection, dispatch, service, mainDir, extDir } = await setup();
    const list = vi.fn(() => [{ id: 'one', path: mainDir }]);
    const edit = vi.fn();
    ctx.provide('workspaceRegistry', { list });
    ctx.provide('configEditor', { edit });
    await registerVscodeRoutes(ctx, () => true).await();
    await registerWorktreeRoutes(ctx, service).await();
    const guest = connection.createPeer({ principal: { kind: 'workspaceGuest' } });
    let current: PeerScope | undefined;
    authentication.register({ authenticate: () => current });
    const data = { workspaceId: 'one', workspacePath: mainDir, path: extDir, pathOrAlias: 'ext', directories: [], vscodeEnabled: false };
    for (const route of ['manager/list', 'manager/config', 'manager/add', 'manager/remove', 'manager/permissions', 'manager/validate', 'vscode/discover', 'vscode/launch', 'worktree/inspect', 'worktree/prepare', 'worktree/delete']) {
        const requests = [request(route, data)];
        if (route === 'manager/list' || route === 'manager/config') requests.push(request(route));
        for (const req of requests) {
            current = undefined;
            expect(connection.admit(req)).toEqual({ rejection: 401 });
            current = guest;
            const admitted = connection.admit(req);
            if (!('peer' in admitted)) throw new Error('Expected authenticated guest');
            expect((await dispatch.fetch(req, admitted.peer)).status, route).toBe(403);
            expect(req.bodyUsed).toBe(false);
        }
    }
    expect(list).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    expect(service.getDirectoriesForWorkspace('one')).toEqual([]);
});

it('preserves directory operations, query filters and exact route lifetime for the owner', async () => {
    const { service, mainDir, extDir, registration, send } = await setup();
    const initial = await send('list');
    expect(initial.headers.get('access-control-allow-origin')).toBeNull();
    expect(initial.headers.get('cache-control')).toBe('no-store');
    expect(await initial.json()).toMatchObject({ ok: true, directories: [{ alias: 'primary' }] });
    const link = { sessionId: 'session', path: extDir, alias: 'ext', readOnly: true };
    expect((await send('add', link, 'text/plain')).status).toBe(415);
    expect((await send('add', { ...link, readOnly: 'no' })).status).toBe(400);
    expect(service.getDirectoriesForWorkspace('one')).toEqual([]);
    expect(await (await send('add', link)).json()).toMatchObject({ ok: true, entry: { alias: 'ext', readOnly: true } });
    const saved = { ok: true, directories: [{ alias: 'ext' }] };
    expect(await (await send('list', { sessionId: 'session' })).json()).toMatchObject({ directories: [{alias:'primary'}, ...saved.directories] });
    expect(await (await send('list?workspaceId=one')).json()).toMatchObject({ directories: [] });
    expect((await send(`list?workspacePath=${encodeURIComponent(mainDir)}`)).status).toBe(400);
    expect(await (await send('remove', { sessionId: 'session', pathOrAlias: 'ext' })).json()).toEqual({ ok: true, removed: true });
    expect(await (await send('validate', { path: extDir })).json()).toMatchObject({ exists: true, isDirectory: true });
    expect((await send('replace', { workspacePath: mainDir, directories: [] })).status).toBe(404);
    expect((await send('remove', {workspaceId:'one',pathOrAlias:'ext'})).status).toBe(400);
    expect((await send('replace')).status).toBe(404);
    expect((await send('list/extra')).status).toBe(404);
    await registration.dispose();
    expect((await send('list')).status).toBe(404);
    expect((await send('config', { enableTools: false })).status).toBe(404);
});

it('accepts only the owner snapshot and readOnly for exactly the additional folders', async () => {
    const { service, mainDir, extDir, send } = await setup();
    const workspaceId = 'one';
    await service.addDirectoryToWorkspace(workspaceId, { path: extDir, alias: 'saved', description: 'legacy' });
    expect((await send('permissions', { workspacePath: mainDir })).status).toBe(400);
    expect((await send('permissions', { workspaceId: 'missing' })).status).toBe(409);
    const result = await (await send('permissions', { workspaceId })).json();
    const revision: string = result.permissions.revision;
    expect(result.permissions.folders).toEqual([{ path: mainDir, primary: true, readOnly: false }, { path: extDir, primary: false, readOnly: false }]);
    const folder = { path: extDir, readOnly: true };
    for (const folders of [[], [folder, folder], [{ ...folder, path: mainDir }], [{ ...folder, alias: 'changed' }], [{ path: extDir, readOnly: 'yes' }]]) {
        expect((await send('permissions', { workspaceId, revision, folders })).status).toBeGreaterThanOrEqual(400);
        expect(service.getDirectoriesForWorkspace(workspaceId)[0]).toMatchObject({ alias: 'saved', readOnly: false });
    }
    expect((await send('permissions', { workspaceId, revision, folders: [folder] })).status).toBe(200);
    expect((await send('permissions', { workspaceId, revision, folders: [{ ...folder, readOnly: false }] })).status).toBe(409);
    expect(service.getDirectoriesForWorkspace(workspaceId)[0]).toMatchObject({ alias: 'saved', description: 'legacy', readOnly: true });
});

it('updates only the active config entry and applies the VS Code switch only after a successful edit', async () => {
    const { send, ctx, extDir, entry, record, onVscodeChanged } = await setup();
    const switches = { enableTools: false, enableContextInjection: true, enforceReadOnly: false };
    expect(await (await send('config')).json()).toMatchObject({ config: { enableTools: true } });
    expect((await send('config', switches)).status).toBe(409);
    for (const field of [...Object.keys(switches), 'vscodeEnabled']) {
        const invalid = await send('config', { ...switches, [field]: 'yes' });
        expect(invalid.status).toBe(400);
        expect(await invalid.json()).toMatchObject({ ok: false, field });
    }
    const current = { defaultDirectories: [{ path: extDir }], enableTools: true };
    let updated: object | undefined;
    const edit = vi.fn(async (target: ConfigEntry, change: ConfigChange) => {
        expect(target).toBe(entry);
        updated = change(current, {});
    });
    ctx.provide('configEditor', { edit });
    expect((await send('config', switches)).status).toBe(200);
    expect(updated).toEqual({ ...current, ...switches });
    edit.mockRejectedValueOnce(new Error('configuration rejected'));
    expect((await send('config', { vscodeEnabled: false })).status).toBe(500);
    expect(onVscodeChanged).not.toHaveBeenCalled();
    expect(await (await send('config')).json()).toMatchObject({ config: { vscodeEnabled: true } });
    expect(record).toHaveBeenLastCalledWith({ event: 'workspace-config-save-failed', level: 'error', operation: 'config', data: { code: 'editRejected' } });
    expect((await send('config', { vscodeEnabled: false })).status).toBe(200);
    expect(updated).toEqual({ ...current, vscodeEnabled: false });
    expect(onVscodeChanged).toHaveBeenCalledExactlyOnceWith(false);
    expect(await (await send('config')).json()).toMatchObject({ config: { vscodeEnabled: false } });
});
