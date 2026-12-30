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

it('recognizes only the VS Code disabled response among forbidden requests', async () => {
    const disabled = { ok: false, code: 'vscodeDisabled' };
    const fetch = vi.fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json(disabled, { status: 403 }))
        .mockResolvedValueOnce(Response.json(disabled, { status: 401 }))
        .mockResolvedValueOnce(new Response('not JSON', { status: 403, headers: { 'Content-Type': 'application/json' } }))
        .mockResolvedValueOnce(Response.json({ ...disabled, ok: true }, { status: 403 }))
        .mockResolvedValueOnce(Response.json(disabled, { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    await expect(discoverVscode('one')).rejects.toMatchObject({ code: 'vscodeDisabled' });
    for (let i = 0; i < 3; i++) await expect(discoverVscode('one')).rejects.toMatchObject({ code: 'accessDenied' });
    await expect(prepareWorktree('one', { mode: 'open', path: '/tree' }, 'inspection')).rejects.toMatchObject({ code: 'accessDenied' });
});

it.each([[409, 'vscodeEnabled'], [400, 'enableTools'], [400, 'other'], [400, '__proto__']] as const)('diagnoses HTTP %s with unrelated field %s without logging server reply text', async (status, field) => {
    const { api, error } = await setup({ ok: false, field, error: 'Internal server details' }, status);
    const previous = api.vscodeEnabled.getSnapshot();

    await expect(api.saveVscodeEnabled(!previous)).rejects.toThrow(`HTTP ${status}`);

    expect(api.vscodeEnabled.getSnapshot()).toBe(previous);
    expect(error).toHaveBeenCalledExactlyOnceWith('[workspace-manager] POST config: server rejected the request', { status });
});

it.each(['enableTools', 'enableContextInjection', 'enforceReadOnly'])('returns only the rejected directory switch %s', async field => {
    const { api, error } = await setup({ ok: false, field, error: 'Internal server details' }, 400);
    const { RejectedSetting } = await import('../src/client/features/manage-workspaces/services/RejectedSetting.ts');
    const save = api.saveGlobalConfig({ enableTools: true, enableContextInjection: true, enforceReadOnly: false });
    await expect(save).rejects.toBeInstanceOf(RejectedSetting);
    await expect(save).rejects.toMatchObject({ field, message: 'Invalid workspace setting' });
    expect(error).not.toHaveBeenCalled();
});
