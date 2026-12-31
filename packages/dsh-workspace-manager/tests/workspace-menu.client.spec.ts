// @vitest-environment jsdom
import type { DshLocaleSnapshot } from '@kalex/dsh-core';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import type { PermissionsRequest } from '../src/client/features/manage-workspaces/models/PermissionsRequest.ts';
import { createSnapshotStore } from '../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { installWorkspaceMenu } from '../src/client/features/manage-workspaces/services/workspaceMenuAdapter.ts';
import type { WorkspaceManagerClientContext } from '../src/client/models/WorkspaceManagerClientContext.ts';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';

const target = Object.freeze({ workspaceId: 'one', path: '/shared', displayTitle: 'Project' });
type Menu = Parameters<WorkspaceManagerClientContext['contextMenus']['register']>[0];

function setup() {
    const disposers: Array<() => void> = [];
    const access = createSnapshotStore(true);
    const source = vi.fn(() => access);
    const whenAccess = vi.fn<WorkspaceManagerClientContext['remoteAccess']['whenAccess']>((_action, install) => install());
    const language = createSnapshotStore<DshLocaleSnapshot>({ active: 'en', revision: 0 });
    const locale = {
        ...language,
        getLocale: language.getSnapshot,
        register: () => () => undefined,
        bind: () => (key: string) => Object.entries(language.getSnapshot().active === 'ru' ? ru : en).find(([name]) => name === key)?.[1] ?? key
    };
    const item = { ...target, title: 'Updated', sessionIds: [], createdAt: '', updatedAt: '' };
    const list = createSnapshotStore({ items: [{ ...item, workspaceId: 'two' }, item] });
    const release = vi.fn();
    const menus: Menu[] = [];
    const context: WorkspaceManagerClientContext = {
        effect: start => {
            const dispose = start() ?? (() => undefined);
            disposers.push(dispose);
            return dispose;
        },
        slots: { inject: (_name, install) => install(), register: vi.fn(() => () => undefined) },
        locale,
        workspaces: { list, create: vi.fn() },
        uiWorkspace: { openSession: vi.fn() },
        sessions: { create: vi.fn() },
        remoteAccess: { source, whenAccess },
        contextMenus: { register: menu => { menus.push(menu); return release; } }
    };
    function unload() {
        while (disposers.length) disposers.pop()?.();
    }
    onTestFinished(unload);
    return { access, language, list, source, menus, release, context, whenAccess, unload };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

it('places one permissions command between native workspace.edit and Git/VS Code, never in the session menu', async () => {
    const { context, menus } = setup();
    const config = { enableTools: true, enableContextInjection: true, enforceReadOnly: true, vscodeEnabled: true };
    vi.stubGlobal('fetch', async () => Response.json({ ok: true, config }));
    const { apply } = await import('../src/client/index.tsx');
    apply(context);

    expect(menus.every(menu => menu.target === 'workspace')).toBe(true);
    // Штатные команды DSH 0.4.0-rc.1 используют порядок 100 и 300.
    const native = [{ id: 'workspace.edit', order: 100 }, { id: 'workspace.delete', order: 300 }];
    const commands = [...native, ...menus].toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    expect(commands.map(command => command.id)).toEqual([
        'workspace.edit', '@kalex/dsh-workspace-manager.permissions', '@kalex/dsh-workspace-manager.worktree',
        'workspace.delete', '@kalex/dsh-workspace-manager.delete-worktree'
    ]);
    expect(menus.flatMap(menu => menu.resolve(target).map(action => action.label))).toEqual([en.permissions, en.worktreeTitle, en.vscodeTitle]);
    const slots = vi.mocked(context.slots.register).mock.calls.map(([slot]) => slot);
    const icons = slots.filter(slot => slot.name === 'contextMenu.icon');
    for (const icon of icons) expect(icon).not.toHaveProperty('id');
    expect(icons.map(icon => icon.key).toSorted()).toEqual([
        '@kalex/dsh-workspace-manager.branch', '@kalex/dsh-workspace-manager.permissions', '@kalex/dsh-workspace-manager.vscode'
    ]);
    expect(menus.flatMap(menu => menu.resolve(target).map(action => action.icon.key))).toEqual([
        '@kalex/dsh-workspace-manager.permissions', '@kalex/dsh-workspace-manager.branch', '@kalex/dsh-workspace-manager.vscode'
    ]);
    expect(slots.filter(slot => slot.name === 'shell.overlay').map(slot => slot.id)).toEqual([
        '@kalex/dsh-workspace-manager.picker', '@kalex/dsh-workspace-manager.permissions', '@kalex/dsh-workspace-manager.worktree',
        '@kalex/dsh-workspace-manager.delete-worktree', '@kalex/dsh-workspace-manager.vscode', '@kalex/dsh-workspace-manager.notifications'
    ]);
    expect(slots.find(slot => slot.id?.endsWith('.notifications'))).toMatchObject({ locale: 'dsh-workspace-manager' });
    expect(slots.filter(slot => slot.name === 'settings.section')).toHaveLength(1);
    expect(slots.filter(slot => slot.name === 'plugins.bundle.config')).toHaveLength(1);
});

it('rejects stale VS Code commands and cancels discovery when the registration ends, even without an overlay', async () => {
    const { context, menus, access, unload } = setup();
    const config = { enableTools: true, enableContextInjection: true, enforceReadOnly: true, vscodeEnabled: true };
    const discovery = Promise.withResolvers<Response>();
    const request = vi.fn((url: URL, _options: RequestInit) => url.pathname.endsWith('/config')
        ? Promise.resolve(Response.json({ ok: true, config })) : discovery.promise);
    vi.stubGlobal('fetch', request);
    const { apply } = await import('../src/client/index.tsx');
    const { vscodeEnabled } = await import('../src/client/features/manage-workspaces/services/addirApi.ts');
    apply(context);
    const action = menus.flatMap(menu => menu.resolve(target)).find(item => item.id === 'vscode');
    if (!action) throw new Error('Missing VS Code action');
    access.set(false);
    action.run();
    access.set(true);
    vscodeEnabled.set(false);
    action.run();
    expect(request).toHaveBeenCalledTimes(1);
    vscodeEnabled.set(true);
    action.run();
    action.run();
    expect(request).toHaveBeenCalledTimes(2);
    const [url, options] = request.mock.calls[1] ?? [];
    expect(url?.pathname).toBe('/api/dsh-workspace-vscode/discover');
    expect(options?.body).toBe(JSON.stringify({ workspaceId: target.workspaceId }));
    expect(options?.signal?.aborted).toBe(false);
    unload();
    expect(options?.signal?.aborted).toBe(true);
    action.run();
    discovery.resolve(Response.json({ ok: true, workspaceFiles: [], targetToken: 'old' }));
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(request).toHaveBeenCalledTimes(2);
});

function menuSetup() {
    const fixture = setup();
    const request = createSnapshotStore<PermissionsRequest | undefined>(undefined);
    const dispose = installWorkspaceMenu(fixture.context, () => fixture.context.locale.bind('dsh-workspace-manager')('permissions'), request);
    const [menu] = fixture.menus;
    if (!menu) throw new Error('Missing workspace menu');
    return { ...fixture, menu, request, dispose };
}

it('uses the captured workspace id for both DSH triggers even with identical names and paths', () => {
    const { menu, request, list, dispose, release } = menuSetup();
    // Rows.tsx передаёт один и тот же вид цели в contextMenu.button и getTriggerProps.
    const button = { kind: 'workspace', value: target };
    const gesture = { kind: 'workspace', value: { ...target, workspaceId: 'two' } };
    for (const trigger of [button, gesture]) {
        expect(menu.target).toBe(trigger.kind);
        const actions = menu.resolve(trigger.value);
        expect(actions.map(action => action.id)).toEqual(['permissions']);
        actions[0]?.run();
        expect(request.getSnapshot()).toMatchObject({ workspaceId: trigger.value.workspaceId, displayTitle: 'Updated' });
        request.set(undefined);
    }
    const [action] = menu.resolve(target);
    list.set({ items: [] });
    action?.run();
    expect(request.getSnapshot()).toBeUndefined();
    dispose();
    expect(release).toHaveBeenCalledOnce();
});

it('updates language and rechecks both workspace and global access for stale callbacks', () => {
    const { menu, source, access, language, request, dispose, whenAccess } = menuSetup();
    const refresh = vi.fn(() => menu.resolve(target).map(item => item.label));
    const detach = menu.observe(target).map(store => store.subscribe(refresh));
    const [action] = menu.resolve(target);
    expect(source).toHaveBeenCalledWith('workspace', 'one', 'workspace/rename');
    expect(whenAccess).toHaveBeenCalledWith('workspace/updateEnvironment', expect.any(Function));
    language.set({ active: 'ru', revision: 1 });
    expect(refresh).toHaveLastReturnedWith(['Права доступа']);
    access.set(false);
    expect(refresh).toHaveLastReturnedWith([]);
    action?.run();
    expect(request.getSnapshot()).toBeUndefined();
    access.set(true);
    expect(refresh).toHaveLastReturnedWith([ru.permissions]);
    action?.run();
    expect(request.getSnapshot()?.workspaceId).toBe('one');
    for (const release of detach) release();
    dispose();
    action?.run();
    expect(request.getSnapshot()).toBeUndefined();
    access.set(false);
    language.set({ active: 'en', revision: 2 });
    expect(refresh).toHaveBeenCalledTimes(3);
});
