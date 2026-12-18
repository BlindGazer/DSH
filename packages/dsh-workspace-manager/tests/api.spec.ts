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
    const service = new WorkspaceDirectoriesServiceImpl(resolveConfig(), mainDir, new AddirStorage(':memory:'));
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
    for (const route of ['manager/list', 'manager/config', 'manager/add', 'manager/remove', 'manager/replace', 'manager/validate', 'vscode/discover', 'vscode/launch', 'worktree/inspect', 'worktree/prepare', 'worktree/delete']) {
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
    expect(service.getDirectoriesForWorkspace(mainDir)).toEqual([]);
});

it('preserves directory operations, query filters and exact route lifetime for the owner', async () => {
    const { service, mainDir, extDir, registration, send } = await setup();
    const initial = await send('list');
    expect(initial.headers.get('access-control-allow-origin')).toBeNull();
    expect(initial.headers.get('cache-control')).toBe('no-store');
    expect(await initial.json()).toMatchObject({ ok: true, directories: [{ alias: 'primary' }] });
    const link = { workspacePath: mainDir, path: extDir, alias: 'ext', readOnly: true };
    expect((await send('add', link, 'text/plain')).status).toBe(415);
    expect((await send('add', { ...link, readOnly: 'no' })).status).toBe(400);
    expect(service.getDirectoriesForWorkspace(mainDir)).toEqual([]);
    expect(await (await send('add', link)).json()).toMatchObject({ ok: true, entry: { alias: 'ext', readOnly: true } });
    const saved = { ok: true, directories: [{ alias: 'ext' }] };
    expect(await (await send('list', { workspacePath: mainDir })).json()).toMatchObject(saved);
    expect(await (await send(`list?workspacePath=${encodeURIComponent(mainDir)}`)).json()).toMatchObject(saved);
    expect(await (await send('remove', { workspacePath: mainDir, pathOrAlias: 'ext' })).json()).toEqual({ ok: true, removed: true });
    expect(await (await send('validate', { path: extDir })).json()).toMatchObject({ exists: true, isDirectory: true });
    expect((await send('replace', { workspacePath: mainDir, directories: [{ path: extDir, alias: 'saved', readOnly: true }] })).status).toBe(200);
    for (const item of [{ path: extDir, readOnly: 'yes' }, { path: extDir }, { path: 'missing', readOnly: false }]) {
        expect((await send('replace', { workspacePath: mainDir, directories: [item] })).status).toBe(400);
        expect(service.getDirectoriesForWorkspace(mainDir)[0]).toMatchObject({ alias: 'saved', readOnly: true });
    }
    expect((await send('replace')).status).toBe(404);
    expect((await send('list/extra')).status).toBe(404);
    await registration.dispose();
    expect((await send('list')).status).toBe(404);
    expect((await send('config', { enableTools: false })).status).toBe(404);
});

it('updates only the active config entry and applies the VS Code switch only after a successful edit', async () => {
    const { send, ctx, extDir, entry, record, onVscodeChanged } = await setup();
    const switches = { enableTools: false, enableContextInjection: true, enforceReadOnly: false };
    expect(await (await send('config')).json()).toMatchObject({ config: { enableTools: true } });
    expect((await send('config', switches)).status).toBe(409);
    expect((await send('config', { enableTools: 'yes' })).status).toBe(400);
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
