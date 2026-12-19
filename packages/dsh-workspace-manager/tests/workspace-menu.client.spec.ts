import type { DshLocaleSnapshot } from '@kalex/dsh-core';
import { expect, it, vi } from 'vitest';
import { createSnapshotStore } from '../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { installWorkspaceMenu } from '../src/client/features/manage-workspaces/services/workspaceMenuAdapter.ts';
import type { WorkspaceManagerClientContext } from '../src/client/models/WorkspaceManagerClientContext.ts';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';

const target = Object.freeze({ workspaceId: 'one', path: '/one', displayTitle: 'One' });

function setup() {
    const access = createSnapshotStore(true);
    const source = vi.fn(() => access);
    const language = createSnapshotStore<DshLocaleSnapshot>({ active: 'en', revision: 0 });
    const locale = { ...language, getLocale: language.getSnapshot, register: vi.fn(), bind: vi.fn() };
    const item = { ...target, title: 'Updated', sessionIds: [], createdAt: '', updatedAt: '' };
    const list = createSnapshotStore({ items: [{ ...item, workspaceId: 'two', path: '/two' }, item] });
    const open = vi.fn();
    const release = vi.fn();
    const register = vi.fn<WorkspaceManagerClientContext['contextMenus']['register']>(() => release);
    const adapter = installWorkspaceMenu({
        locale, workspaces: { list, create: vi.fn(), rename: vi.fn(), delete: vi.fn() },
        remoteAccess: { source }, contextMenus: { register }
    }, () => language.getSnapshot().active === 'ru' ? ru.edit : en.edit, open);
    const dispose = adapter.register();
    const menu = register.mock.calls[0]?.[0];
    if (!menu) throw new Error('Missing workspace menu');
    return { access, language, list, source, menu, open, register, release, dispose, openEdit: adapter.openEdit };
}

it('contributes a single Edit beside native Rename, never to session menus', () => {
    const { menu, register, dispose, release, open, list } = setup();
    expect(register).toHaveBeenCalledTimes(1);
    expect(menu).toMatchObject({ target: 'workspace', id: '@kalex/dsh-workspace-manager.edit', order: 110 });
    const actions = menu.resolve(target);
    expect(actions.map(item => item.label)).toEqual([en.edit]);
    actions[0]?.run();
    expect(open).toHaveBeenCalledExactlyOnceWith({ ...target, displayTitle: 'Updated' });
    list.set({ items: [] });
    actions[0]?.run();
    expect(open).toHaveBeenCalledTimes(1);
    dispose();
    expect(release).toHaveBeenCalledTimes(1);
});

it('refreshes localized labels and access in an open menu and rechecks stale actions and settings', () => {
    const { menu, source, access, language, open, openEdit, dispose } = setup();
    const refresh = vi.fn(() => menu.resolve(target).map(item => item.label));
    const detach = menu.observe(target).map(store => store.subscribe(refresh));
    const [action] = menu.resolve(target);
    expect(source).toHaveBeenCalledWith('workspace', 'one', 'workspace/rename');
    language.set({ active: 'ru', revision: 1 });
    expect(refresh).toHaveLastReturnedWith(['Изменить']);
    access.set(false);
    expect(refresh).toHaveLastReturnedWith([]);
    action?.run();
    openEdit('one');
    expect(open).not.toHaveBeenCalled();
    access.set(true);
    expect(refresh).toHaveLastReturnedWith([ru.edit]);
    openEdit('two');
    expect(open).toHaveBeenCalledExactlyOnceWith({ workspaceId: 'two', path: '/two', displayTitle: 'Updated' });
    for (const release of detach) release();
    dispose();
    access.set(false);
    language.set({ active: 'en', revision: 2 });
    expect(refresh).toHaveBeenCalledTimes(3);
});
