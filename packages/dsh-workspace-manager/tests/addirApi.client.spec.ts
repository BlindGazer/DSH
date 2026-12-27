// @vitest-environment jsdom
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { discoverVscode, prepareWorktree } from '../src/client/worktreeApi.ts';

it('keeps directory, editor and Git operations under the shell base path', async () => {
    const base = document.createElement('base');
    base.href = '/nested/dsh/';
    document.head.append(base);
    onTestFinished(() => base.remove());
    const fetch = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>()
        .mockResolvedValueOnce(Response.json({ ok: true, config: { enableTools: true, enableContextInjection: true, enforceReadOnly: true } }))
        .mockResolvedValueOnce(Response.json({ ok: true, workspaceFiles: [], targetToken: 'discovery' }))
        .mockResolvedValueOnce(Response.json({ ok: true, path: '/tree' }));
    vi.stubGlobal('fetch', fetch);
    const { fetchGlobalConfig } = await import('../src/client/features/manage-workspaces/services/addirApi.ts');
    await fetchGlobalConfig();
    await discoverVscode('one');
    await prepareWorktree('one', { mode: 'open', path: '/tree' }, 'inspection');
    expect(fetch.mock.calls.map(([url]) => url.href)).toEqual(['manager/config', 'vscode/discover', 'worktree/prepare'].map(route => `${location.origin}/nested/dsh/api/dsh-workspace-${route}`));
    expect(fetch.mock.calls[2]?.[1].body).toBe(JSON.stringify({ workspaceId: 'one', selection: { mode: 'open', path: '/tree' }, targetToken: 'inspection' }));
});

async function setup(body: object, status = 200) {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status })));
    const api = await import('../src/client/features/manage-workspaces/services/addirApi.ts');
    return { api, error };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
});

it('rejects a malformed configuration without updating the switch', async () => {
    const { api, error } = await setup({ ok: true, config: { vscodeEnabled: false } });
    const previous = api.vscodeEnabled.getSnapshot();

    await expect(api.fetchGlobalConfig()).rejects.toThrow('Invalid configuration payload');

    expect(api.vscodeEnabled.getSnapshot()).toBe(previous);
    expect(error).toHaveBeenCalledExactlyOnceWith('[workspace-manager] GET config: invalid configuration payload');
});

it('diagnoses a rejected switch save without logging server reply text', async () => {
    const { api, error } = await setup({ ok: false, error: 'Internal server details' }, 409);
    const previous = api.vscodeEnabled.getSnapshot();

    await expect(api.saveVscodeEnabled(!previous)).rejects.toThrow('HTTP 409');

    expect(api.vscodeEnabled.getSnapshot()).toBe(previous);
    expect(error).toHaveBeenCalledExactlyOnceWith('[workspace-manager] POST config: server rejected the request', { status: 409 });
});
