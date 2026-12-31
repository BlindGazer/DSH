// @vitest-environment jsdom
import type { DshResponsiveProps, DshSlotRegistrationOptions, DshThemeProps } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type ComponentType, createElement } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { WorkspaceManagerClientContext } from '../src/client/models/WorkspaceManagerClientContext.ts';
import { createSnapshotStore } from '../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { en } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { mountNotifications } from './utils/tests/mocks/notifications.tsx';

const api = '../src/client/worktreeApi.ts';

// При isolate: false соседний тест мог загрузить окно удаления с настоящим API.
beforeAll(() => { vi.resetModules(); });

beforeEach(() => {
    vi.doMock(api, () => ({
        inspectWorktrees: vi.fn(async () => ({
            targetToken: 'inspection',
            currentBranch: 'main', isLinkedWorktree: false, defaultBasePath: '/repo-worktrees', branches: ['main'], occupiedBranches: ['main'],
            checkouts: [{ path: '/repo-worktrees/work', branch: 'work' }]
        })),
        prepareWorktree: vi.fn(async () => '/repo-worktrees/work'),
        deleteWorktree: vi.fn(async () => ['branchDeleteFailed'])
    }));
    const config = { enableTools: true, enableContextInjection: true, enforceReadOnly: true };
    vi.stubGlobal('fetch', async () => Response.json({ ok: true, config }));
});

const shell: DshThemeProps & DshResponsiveProps = {
    useTheme: select => select({ active: { colorScheme: 'light' } }),
    useMobile: () => false,
    useMediaQuery: () => false
};
const dispose: Array<() => void> = [];

it.each([true, false])('hides deletion without selectable checkouts (linked: %s)', async isLinkedWorktree => {
    const { createWorktreeMenuSource } = await import('../src/client/features/worktree/worktreeMenuSource.ts');
    const { inspectWorktrees } = await import('../src/client/worktreeApi.ts');
    const inspected = Promise.resolve({ targetToken: 'inspection', currentBranch: 'main', isLinkedWorktree, defaultBasePath: '/worktrees', branches: ['main'], occupiedBranches: ['main'], checkouts: [{ path: '/repo', branch: 'main' }], deletableCheckouts: [] });
    vi.mocked(inspectWorktrees).mockReturnValueOnce(inspected);
    const source = createWorktreeMenuSource('workspace', createSnapshotStore(true));
    const release = source.subscribe(() => undefined);
    await inspected;
    expect(source.getSnapshot()).toBe(false);
    expect(source.getRepository()).toBeUndefined();
    release();
});

it('starts one inspection only while allowed and ignores the result after revocation', async () => {
    const { createWorktreeMenuSource } = await import('../src/client/features/worktree/worktreeMenuSource.ts');
    const { inspectWorktrees } = await import('../src/client/worktreeApi.ts');
    const access = createSnapshotStore(false);
    const source = createWorktreeMenuSource('workspace', access);
    const inspect = vi.mocked(inspectWorktrees);
    const checkout = { path: '/worktrees/a', branch: 'a' };
    const result = Promise.resolve({ targetToken: 'inspection', currentBranch: 'main', isLinkedWorktree: false, defaultBasePath: '/worktrees', branches: ['main'], occupiedBranches: ['main'], checkouts: [checkout], deletableCheckouts: [checkout] });
    inspect.mockReturnValueOnce(result).mockReturnValueOnce(result);
    const first = source.subscribe(vi.fn());
    const second = source.subscribe(vi.fn());
    expect(inspect).not.toHaveBeenCalled();
    access.set(true);
    expect(inspect).toHaveBeenCalledTimes(1);
    access.set(false);
    expect(inspect.mock.calls[0]?.[1]?.aborted).toBe(true);
    await result;
    expect(source.getRepository()).toBeUndefined();
    access.set(true);
    await result;
    expect(source.getSnapshot()).toBe(true);
    first();
    expect(source.getSnapshot()).toBe(true);
    second();
    expect(source.getSnapshot()).toBe(false);
    access.set(false);
    access.set(true);
    expect(inspect).toHaveBeenCalledTimes(2);
});

it('keeps a literal branch name and every distinct cleanup result in one notice', async () => {
    mountNotifications();
    const { reportWorktreeDeletion } = await import('../src/client/features/worktree/reportWorktreeDeletion.ts');
    act(() => reportWorktreeDeletion(
        ['mergeCleanupFailed', 'branchDeleteFailed', 'workspaceDeleteFailed', 'branchDeleteFailed'],
        { branch: 'fix/$&', path: '/linked/feature' }
    ));
    expect(screen.getByRole('status').textContent).toBe(`Worktree deleted, but branch fix/$& remains.\n${en.worktreeMergeCleanupFailed}\n${en.worktreeWorkspaceDeleteFailed}\n/linked/feature`);
    expect(screen.queryByText(/More:/)).toBeNull();
});

it.each([true, false])('shows server warnings without deleting a registration on the client (registered: %s)', async registered => {
    mountNotifications();
    const { apply } = await import('../src/client/index.tsx');
    const { inspectWorktrees, deleteWorktree } = await import('../src/client/worktreeApi.ts');
    if (registered) vi.mocked(deleteWorktree).mockResolvedValueOnce(['workspaceDeleteFailed']);
    const target = { workspaceId: 'root', path: 'D:\\repo', displayTitle: 'Repo' };
    const checkout = { path: 'D:/repo-worktrees/work', branch: 'work' };
    const other = { path: 'D:/repo-worktrees/other', branch: 'other' };
    const items = [target, { workspaceId: 'other', path: other.path }, ...(registered ? [{ workspaceId: 'work', path: 'D:\\repo-worktrees\\work' }] : [])].map(item => ({ ...item, title: '', createdAt: '', updatedAt: '', sessionIds: [] }));
    const access = createSnapshotStore(true);
    vi.mocked(inspectWorktrees).mockResolvedValueOnce({
        targetToken: 'inspection',
        currentBranch: 'main', isLinkedWorktree: false, defaultBasePath: 'D:/repo-worktrees',
        branches: ['main', 'work'], occupiedBranches: ['main', 'work'], checkouts: [other, checkout], deletableCheckouts: [other, checkout]
    });
    type Menu = Parameters<WorkspaceManagerClientContext['contextMenus']['register']>[0];
    const menus: Menu[] = [];
    let overlay: ComponentType<DshThemeProps & DshResponsiveProps & { t: (key: keyof typeof en) => string }> | undefined;
    const context = {
        effect: (start: () => () => void) => { const release = start(); dispose.push(release); return release; },
        contextMenus: { register: (menu: Menu) => { menus.push(menu); return () => undefined; } },
        remoteAccess: { source: () => access, whenAccess: (_action: string, start: () => () => void) => start() },
        slots: {
            inject: (_: string, install: () => () => void) => {
                const release = install();
                dispose.push(release);
                return release;
            },
            register: ({ name, id }: DshSlotRegistrationOptions, component: ComponentType<DshThemeProps & DshResponsiveProps & { t: (key: keyof typeof en) => string }>) => {
                if (name === 'shell.overlay' && id === '@kalex/dsh-workspace-manager.delete-worktree') overlay = component;
                return () => undefined;
            }
        },
        locale: {
            register: () => () => undefined,
            bind: () => (key: string) => key === 'rename' ? 'Rename' : Object.entries(en).find(([name]) => name === key)?.[1] ?? key,
            getLocale: () => ({ active: 'en' as const, revision: 0 }),
            subscribe: () => () => undefined,
            getSnapshot: () => ({ active: 'en' as const, revision: 0 })
        },
        workspaces: { list: createSnapshotStore({ items }), create: vi.fn(), rename: vi.fn(), delete: vi.fn() },
        uiWorkspace: { openSession: vi.fn() },
        sessions: { create: vi.fn() }
    };
    apply(context as Parameters<typeof apply>[0]);
    const menu = menus.find(item => item.id.endsWith('.delete-worktree'));
    if (!menu || !overlay) throw new Error('Expected a delete contribution and shell overlay');
    expect(menu.order).toBe(1000);
    const unsubscribe = menu.observe(target).map(source => source.subscribe(() => undefined));
    await waitFor(() => expect(menu.resolve(target)).toHaveLength(1));
    const [action] = menu.resolve(target);
    expect(action).toMatchObject({ icon: { key: '@kalex/dsh-workspace-manager.branch' }, danger: true });
    expect(action).not.toHaveProperty('separatorBefore');
    expect(action).not.toHaveProperty('afterContent');
    for (const release of unsubscribe) release();
    access.set(false);
    action?.run();
    const view = render(createElement(overlay, { ...shell, t: key => en[key] }));
    expect(screen.queryByText(en.worktreeDeleteFolder)).toBeNull();
    view.unmount();
    access.set(true);
    action?.run();
    render(createElement(overlay, { ...shell, t: key => en[key] }));
    expect(screen.getByText(en.worktreeDeleteFolder)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.worktreeCheckout }));
    fireEvent.click(screen.getByRole('button', { name: `work (${checkout.path})` }));
    fireEvent.click(screen.getByRole('checkbox', { name: en.worktreeDeleteBranch }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.worktreeDeleteAction })); });
    const warning = registered ? `Worktree work deleted.\n${en.worktreeWorkspaceDeleteFailed}` : 'Worktree deleted, but branch work remains.';
    expect((await screen.findByRole('status')).textContent).toBe(`${warning}\n${checkout.path}`);
    expect(deleteWorktree).toHaveBeenCalledExactlyOnceWith(target.workspaceId, {
        targetToken: 'inspection', worktreePath: checkout.path, expectedBranch: checkout.branch, deleteBranch: true
    });
    expect(context.workspaces.delete).not.toHaveBeenCalled();
    expect(screen.queryByText(en.worktreeDeleteFolder)).toBeNull();
});

afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
    for (const effect of dispose.splice(0)) effect();
    vi.doUnmock(api);
    vi.resetModules();
});

it('opens an explicitly new session in the selected worktree via the native workspace menu', async () => {
    const { apply } = await import('../src/client/index.tsx');
    type Menu = Parameters<WorkspaceManagerClientContext['contextMenus']['register']>[0];
    let menu: Menu | undefined;
    let overlay: ComponentType<DshThemeProps & DshResponsiveProps & { t: (key: keyof typeof en) => string }> | undefined;
    const workspaceCreate = vi.fn(async ({path}: {path: string}) => ({ workspaceId: 'registered-worktree', path, title: '', createdAt: '', updatedAt: '', sessionIds: [] }));
    const sessionCreate = vi.fn(async () => 'fresh-session');
    const openSession = vi.fn().mockImplementationOnce(() => { throw new Error('Navigation failed'); });
    const target = { workspaceId: 'source', path: '/repo', displayTitle: 'Repo' };
    const allowed = createSnapshotStore(false);
    const destination = createSnapshotStore(false);
    const context = {
        effect: (start: () => () => void) => { const release = start(); dispose.push(release); return release; },
        contextMenus: { register: (input: Menu) => { if (input.id.endsWith('.worktree')) menu = input; return () => undefined; } },
        remoteAccess: { source: (_kind: 'workspace', id: string) => id === target.workspaceId ? allowed : destination, whenAccess: (_action: string, start: () => () => void) => start() },
        slots: {
            inject: (_: string, install: () => () => void) => {
                const release = install();
                dispose.push(release);
                return release;
            },
            register: ({ name, id }: DshSlotRegistrationOptions, component: ComponentType<DshThemeProps & DshResponsiveProps & { t: (key: keyof typeof en) => string }>) => {
                if (name === 'shell.overlay' && id === '@kalex/dsh-workspace-manager.worktree') overlay = component;
                return () => undefined;
            }
        },
        locale: { register: () => () => undefined, bind: () => (key: string) => Object.entries(en).find(([name]) => name === key)?.[1] ?? key, subscribe: () => () => undefined, getSnapshot: () => ({active: 'en' as const, revision: 0}), getLocale: () => ({active: 'en' as const, revision: 0}) },
        workspaces: { list: createSnapshotStore({ items: [] }), create: workspaceCreate, rename: vi.fn(), delete: vi.fn() },
        sessions: { create: sessionCreate },
        uiWorkspace: { openSession }
    };
    const stylesBefore = [...document.head.querySelectorAll('style')];
    apply(context as WorkspaceManagerClientContext);
    expect([...document.head.querySelectorAll('style')]).toEqual(stylesBefore);
    if (!menu || !overlay) throw new Error('Expected a native menu contribution and a shell overlay');
    expect(menu.target).toBe('workspace');
    expect(menu.order).toBeGreaterThan(100);
    expect(menu.resolve(target)).toEqual([]);
    allowed.set(true);
    const [action] = menu.resolve(target);
    expect(action?.label).toBe(en.worktreeTitle);
    action?.run();
    render(createElement(overlay, { ...shell, t: key => en[key] }));
    fireEvent.click(await screen.findByRole('radio', { name: /Open existing worktree/i }));
    fireEvent.click(screen.getByRole('button', { name: en.worktreeOpenDirectory }));
    fireEvent.click(screen.getByRole('button', { name: 'work (/repo-worktrees/work)' }));
    fireEvent.click(screen.getByRole('button', { name: en.worktreeOpenAction }));
    const retry = await screen.findByRole('button', { name: en.worktreeRetryOpen });
    expect(sessionCreate).not.toHaveBeenCalled();
    destination.set(true);
    fireEvent.click(retry);
    await waitFor(() => expect(openSession).toHaveBeenCalledTimes(1));
    fireEvent.click(retry);
    await waitFor(() => expect(openSession).toHaveBeenCalledTimes(2));
    expect(openSession).toHaveBeenLastCalledWith('fresh-session');
    expect(workspaceCreate).toHaveBeenCalledExactlyOnceWith({ path: '/repo-worktrees/work' });
    expect(sessionCreate).toHaveBeenCalledExactlyOnceWith({ workspaceId: 'registered-worktree' });
});
