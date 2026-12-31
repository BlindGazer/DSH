// @vitest-environment jsdom
import { Delay, TestId, TrashIcon } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { focusWhilePressed, mockNoticeOverlap } from '../../dsh-core/test/utils/tests/mocks/noticeOverlap.ts';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { mountNotifications } from '../tests/utils/tests/mocks/notifications.tsx';
import { demoLabels } from './src/constants/localizations/demo.ts';
import { createDemoApi, vscodeDelay } from './src/demoApi.ts';
import { WorkspaceDemo } from './src/WorkspaceDemo.tsx';

const labels = demoLabels.en;

// Интеграция: каждый запуск получает своё хранилище VS Code и очередь документа.
beforeEach(() => {
    vi.resetModules();
    const key = Symbol.for('@kalex/dsh-core/notification-queue/v1');
    const previous = Object.getOwnPropertyDescriptor(document, key);
    Reflect.deleteProperty(document, key);
    return () => {
        if (previous) Object.defineProperty(document, key, previous);
        else Reflect.deleteProperty(document, key);
    };
});

async function setup() {
    const publish = vi.spyOn(await import('@kalex/dsh-core'), 'publishNotification');
    const { startDemo } = await import('./src/runtime.ts');
    const network = vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected network access'));
    vi.stubGlobal('fetch', network);
    const runtime = startDemo();
    onTestFinished(() => {
        runtime.dispose();
        expect(network).not.toHaveBeenCalled();
    });
    const page = render(<WorkspaceDemo runtime={runtime} locale="en" theme="light" />);
    return { runtime, page, publish };
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
});

async function click(name: string) {
    const control = await screen.findByRole('button', { name });
    await act(async () => {
        fireEvent.click(control);
    });
}

async function vscodeExample(example: string) {
    const demo = await setup();
    const requests = vi.spyOn(demo.runtime.api, 'request');
    await click(labels.scenario);
    await click(example);
    const menu = screen.getByRole('button', { expanded: true });
    function checkRequests(searches: number, launches: number, locale: 'en' | 'ru' = 'en') {
        const copy = demoLabels[locale];
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('vscode/discover'))).toHaveLength(searches);
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('vscode/launch'))).toHaveLength(launches);
        expect(screen.getByText(`${copy.searches}: ${searches}, ${copy.launches}: ${launches}`)).toBeTruthy();
    }
    function checkLaunch(workspaceFile?: string) {
        const body = requests.mock.calls.find(([url]) => String(url).endsWith('vscode/launch'))?.[1]?.body;
        expect(typeof body === 'string' && JSON.parse(body)).toEqual({ workspaceId: 'demo', targetToken: 'demo', workspaceFile });
    }
    return { ...demo, menu, checkLaunch, checkRequests };
}

function reconnect() {
    fireEvent.keyDown(document, { key: 'F8', shiftKey: true });
}

function reconnectDialog() {
    const previous = screen.getByRole('dialog');
    reconnect();
    const current = screen.getByRole('dialog');
    expect(current).not.toBe(previous);
    expect(document.activeElement).toBe(current);
}

async function advance(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

it('validates synthetic POSIX, drive and UNC paths without creating trees for invalid input or using the network', async () => {
    const network = vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected network access'));
    vi.stubGlobal('fetch', network);
    const api = createDemoApi();
    async function prepare(basePath: string, folderName: string, branch: string) {
        const selection = { mode: 'new', sourceBranch: 'main', branch, basePath, folderName };
        const url = new URL('https://demo.invalid/api/dsh-workspace-worktree/prepare');
        const response = await api.request(url, { method: 'POST', body: JSON.stringify({ selection }) });
        return response.json();
    }
    for (const name of ['/bad', 'bad:name', 'foo?', 'CON', 'LPT1.txt', 'trailing.', 'trailing ']) {
        expect(await prepare('/tmp', name, 'demo')).toEqual({ ok: false, code: 'invalidFolder' });
    }
    const share = '\\\\demo.invalid\\share';
    for (const path of [
        'relative',
        'D:folder',
        '/tmp/../other',
        '/tmp/\0',
        'D:\\work\\..',
        'D:\\work\\CON',
        '\\demo.invalid\\share',
        '\\\\demo.invalid',
        '\\\\demo.invalid\\',
        '\\\\?\\C:\\work',
        '\\\\.\\device',
        `${share}\\..\\other`,
        `${share}\\bad:name`
    ]) {
        expect(await prepare(path, 'demo', 'demo')).toEqual({ ok: false, code: 'invalidBasePath' });
    }
    expect(await prepare('/tmp', 'demo', 'demo')).toEqual({ ok: true, path: '/tmp/demo' });
    expect(await prepare('D:/work/', 'demo', 'second')).toEqual({ ok: true, path: 'D:\\work\\demo' });
    expect(await prepare(share, 'demo', 'third')).toEqual({ ok: true, path: `${share}\\demo` });
    expect(await prepare(`${share}\\work\\`, 'demo', 'fourth')).toEqual({ ok: true, path: `${share}\\work\\demo` });
    expect(network).not.toHaveBeenCalled();
});

describe('Workspace Manager demo using client registrations', () => {
    it('renders the approved outlines and keeps the native trash before the destructive branch', async () => {
        const { runtime, page } = await setup();
        const branch = 'M6 3v13m2 3a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 16c0-7 12-1 12-9m2-2a2 2 0 1 1-4 0 2 2 0 1 1 4 0';
        const trash = render(<TrashIcon size={16} />).container.firstElementChild;
        await screen.findByRole('button', { name: en.worktreeDelete });
        for (const locale of ['en', 'ru'] as const) {
            const copy = locale === 'en' ? en : ru;
            const native = demoLabels[locale];
            page.rerender(<WorkspaceDemo runtime={runtime} locale={locale} theme={locale === 'en' ? 'light' : 'dark'} />);
            const commands = [...page.container.querySelectorAll<HTMLButtonElement>('[data-command]')];
            expect(commands.map(button => button.textContent)).toEqual([
                native.edit,
                copy.permissions,
                copy.worktreeTitle,
                copy.vscodeTitle,
                native.reveal,
                native.archive,
                native.delete,
                copy.worktreeDelete
            ]);
            expect(commands.filter(button => button.dataset.danger === 'true').map(button => button.textContent)).toEqual([
                native.delete,
                copy.worktreeDelete
            ]);
            expect(screen.getByRole('button', { name: native.delete }).querySelector('svg')?.isEqualNode(trash)).toBe(true);
            for (const [name, path] of [
                [copy.permissions, 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3'],
                [copy.worktreeTitle, branch],
                [copy.vscodeTitle, 'M3 7l2-2 11 9V9L5 19l-2-2L16 3l5 2v14l-5 2zM16 3v18'],
                [copy.worktreeDelete, branch]
            ] as const) {
                const button = screen.getByRole('button', { name });
                const svg = button.querySelector('svg[aria-hidden="true"][focusable="false"][stroke="currentColor"][fill="none"]');
                expect(svg?.querySelector('path')?.getAttribute('d')).toBe(path);
            }
        }
    });

    it('uses each command icon key and danger flag, not the command id or a fallback drawing', async () => {
        const { runtime, page } = await setup();
        const button = (name: string) => page.getByRole('button', { name });
        const lock = button(en.permissions).querySelector('svg');
        const slots = runtime.slots.map(slot =>
            slot.name === 'contextMenu.icon' && slot.key === '@kalex/dsh-workspace-manager.permissions'
                ? { ...slot, key: 'alternate-lock' }
                : slot
        );
        const menus = runtime.menus.map(menu => ({
            ...menu,
            resolve: (target: Parameters<typeof menu.resolve>[0]) =>
                menu.resolve(target).map(action => ({
                    ...action,
                    icon: { key: action.id === 'worktree' ? 'alternate-lock' : 'missing' },
                    danger: action.id === 'worktree'
                }))
        }));
        page.rerender(<WorkspaceDemo runtime={{ ...runtime, menus, slots }} locale="en" theme="light" />);
        await screen.findByRole('button', { name: en.worktreeDelete });
        expect(button(en.worktreeTitle).querySelector('svg')?.isEqualNode(lock)).toBe(true);
        expect(button(en.worktreeTitle).dataset.danger).toBe('true');
        expect(button(en.worktreeDelete).dataset.danger).toBe('false');
        for (const name of [en.permissions, en.vscodeTitle, en.worktreeDelete]) expect(button(name).querySelector('svg')).toBeNull();
        expect(button(labels.delete).querySelector('svg')).not.toBeNull();
    });

    it('keeps one permissions editor across language and theme changes, restores focus and persists changes only in memory', async () => {
        const { runtime, page, publish } = await setup();
        expect(runtime.slots.filter(slot => slot.name === 'plugins.bundle.config')).toMatchObject([
            { key: '@kalex/dsh-workspace-manager' }
        ]);
        const menu = screen.getByRole('button', { expanded: true });
        const first = await screen.findByText(labels.edit);
        fireEvent.keyDown(first, { key: 'ArrowDown' });
        expect(document.activeElement?.textContent).toBe(en.permissions);
        await click(en.permissions);
        fireEvent.click(await screen.findByRole('switch', { checked: true }));
        page.rerender(<WorkspaceDemo runtime={runtime} locale="ru" theme="dark" />);
        expect(screen.getByRole('switch', { checked: false })).toBeTruthy();
        expect(screen.getByText(ru.primary).closest('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
        await click(ru.save);
        expect(document.activeElement).toBe(menu);
        fireEvent.click(menu);
        await click(ru.permissions);
        expect(await screen.findByRole('switch', { checked: false })).toBeTruthy();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(menu);
        expect(publish).not.toHaveBeenCalled();
    });

    it('uses the shared tooltip for the workspace menu without a second native title', async () => {
        await setup();
        const menu = await screen.findByRole('button', { name: labels.menu, expanded: true });
        expect(menu.hasAttribute('title')).toBe(false);
        fireEvent.pointerEnter(menu, { pointerType: 'mouse' });
        expect(screen.getAllByText(labels.menu)).toHaveLength(2);
        fireEvent.pointerLeave(menu, { pointerType: 'mouse' });
        expect(screen.getAllByText(labels.menu)).toHaveLength(1);
    });

    it.each([
        [labels.examples.pageLoad, en.featuresLoadFailed, 1],
        [labels.examples.generalLoad, en.globalLoadFailed, 3]
    ] as const)('opens %s and allows an explicit retry on the same tab', async (example, message, count) => {
        const { publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        fireEvent.change(screen.getByPlaceholderText(labels.search), { target: { value: 'load failed' } });
        await click(example);
        expect(await screen.findByText(message)).toBeTruthy();
        await click(en.retry);
        expect(screen.getAllByRole('switch')).toHaveLength(count);
        expect(screen.queryByText(message)).toBeNull();
        await click(labels.scenario);
        await click(example);
        expect(await screen.findByText(message)).toBeTruthy();
        expect(publish).not.toHaveBeenCalled();
    });

    it.each([labels.page, labels.settings])('shows the rejection by the focused switch on %s and retries silently', async tab => {
        const { runtime, page, publish } = await setup();
        await click(tab);
        await click(labels.scenario);
        await click(labels.examples.settingsField);
        const general = tab === labels.settings;
        const toggle = screen.getByRole('switch', { name: general ? en.guard : en.vscodeFeature });
        const requests = vi.spyOn(runtime.api, 'request');
        const change = async () => {
            toggle.focus();
            await act(async () => {
                fireEvent.click(toggle);
            });
            if (general) {
                screen.getByRole('button', { name: en.save }).focus();
                await click(en.save);
            }
        };
        await change();
        expect(document.activeElement).toBe(toggle);
        expect(toggle.parentElement?.dataset.invalid).toBe('true');
        expect(toggle.getAttribute('aria-checked')).toBe(String(!general));
        expect(toggle.parentElement?.contains(screen.getByText(en.settingRejected))).toBe(true);
        if (general) fireEvent.click(screen.getByRole('switch', { name: en.context }));
        page.rerender(<WorkspaceDemo runtime={runtime} locale="ru" theme="dark" />);
        expect(toggle.parentElement?.contains(screen.getByText(ru.settingRejected))).toBe(true);
        page.rerender(<WorkspaceDemo runtime={runtime} locale="en" theme="light" />);
        expect(requests).toHaveBeenCalledTimes(1);
        await change();
        expect(screen.queryByText(en.settingRejected)).toBeNull();
        expect(toggle.parentElement?.dataset.invalid).toBe('false');
        expect(toggle.getAttribute('aria-checked')).toBe(String(general));
        if (general) expect(screen.getByRole('switch', { name: en.context, checked: false })).toBeTruthy();
        expect(requests).toHaveBeenCalledTimes(2);
        expect(publish).not.toHaveBeenCalled();
    });

    it('reports a failed menu visibility write once, keeps the saved state and retries silently', async () => {
        mountNotifications();
        const { runtime, publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.page);
        await click(labels.scenario);
        await click(labels.examples.settingsFailure);
        const toggle = screen.getByRole('switch', { name: en.vscodeFeature });
        const requests = vi.spyOn(runtime.api, 'request');
        for (const expected of [true, false]) {
            await act(async () => {
                fireEvent.click(toggle);
            });
            expect(toggle.getAttribute('aria-checked')).toBe(String(expected));
            expect(publish).toHaveBeenCalledTimes(1);
            expect(screen.getByRole('alert').textContent).toBe(en.featuresSaveFailed);
        }
        expect(requests).toHaveBeenCalledTimes(2);
    });

    it('distinguishes lost permission to edit folders from restricted session creation', async () => {
        const { publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(labels.examples.restricted);
        expect(screen.queryByText(en.worktreeTitle)).toBeNull();
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        expect(screen.queryByText(en.vscodeTitle)).toBeNull();
        expect(screen.getByRole('button', { name: labels.session })).toHaveProperty('disabled', true);
        expect(screen.getByText(en.permissions)).toBeTruthy();
        await click(labels.scenario);
        await click(labels.examples.revoked);
        await click(en.permissions);
        fireEvent.click(await screen.findByRole('switch', { checked: true }));
        await click(en.save);
        expect(screen.queryByRole('dialog')).toBeNull();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { expanded: false }));
        });
        expect(screen.queryByText(en.permissions)).toBeNull();
        expect(await screen.findByText(en.worktreeDelete)).toBeTruthy();
        expect(publish).not.toHaveBeenCalled();
    });

    it('scrolls covered menu actions into view in the native deletion order', async () => {
        mountNotifications();
        await setup();
        await click(labels.session);
        const last = await screen.findByRole('button', { name: en.worktreeDelete });
        const native = screen.getByRole('button', { name: labels.delete });
        const scroll = mockNoticeOverlap(screen.getByRole('complementary'), native, last);
        fireEvent.keyDown(screen.getByText(labels.edit), { key: 'End' });
        expect(document.activeElement).toBe(last);
        fireEvent.keyDown(last, { key: 'ArrowUp' });
        expect(document.activeElement).toBe(native);
        expect(scroll).toHaveBeenCalledTimes(2);
    });

    it('keeps a partially covered Save in place through pointer focus and resize until one retry', async () => {
        mountNotifications();
        const { runtime, publish } = await setup();
        await click(labels.scenario);
        await click(labels.examples.settingsFailure);
        await click(en.save);
        const notice = screen.getByRole('complementary');
        expect(publish).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert').textContent).toBe(en.globalSaveFailed);
        const save = screen.getByRole('button', { name: en.save });
        screen.getByRole('switch', { name: en.guard }).focus();
        const scroll = mockNoticeOverlap(notice, save);
        // В jsdom прокрутка не меняет координаты. После неё кнопка уже выше карточки, как в панели демо.
        scroll.mockImplementationOnce(() => {
            const { x, width, height } = save.getBoundingClientRect();
            save.getBoundingClientRect = () => new DOMRect(x, 427, width, height);
        });
        const retry = vi.spyOn(runtime.api, 'request');
        act(() => focusWhilePressed(save));
        expect(scroll).not.toHaveBeenCalled();
        await act(async () => save.click());
        expect(scroll).toHaveBeenCalledTimes(1);
        expect(save.getBoundingClientRect().bottom).toBeLessThan(notice.getBoundingClientRect().top);
        fireEvent.resize(window);
        expect(scroll).toHaveBeenCalledTimes(1);
        expect(retry).toHaveBeenCalledTimes(1);
        expect(retry.mock.calls[0]?.[1]?.method).toBe('POST');
        expect(document.activeElement).toBe(save);
        expect(publish).toHaveBeenCalledTimes(1);
    });

    it('applies the VS Code toggle immediately, preserves the three directory switches and keeps native actions', async () => {
        const { publish } = await setup();
        await click(labels.page);
        const toggle = await screen.findByRole('switch', { name: en.vscodeFeature, checked: true });
        await waitFor(() => expect(toggle).toHaveProperty('disabled', false));
        await act(async () => {
            fireEvent.click(toggle);
        });
        await click(labels.settings);
        expect(await screen.findAllByRole('switch')).toHaveLength(3);
        for (const name of [en.tools, en.context, en.guard]) expect(screen.getByRole('switch', { name, checked: true })).toBeTruthy();
        await click(labels.menu);
        expect(screen.queryByText(en.vscodeTitle)).toBeNull();
        for (const label of [labels.edit, labels.reveal, labels.archive, labels.delete, en.permissions, en.worktreeTitle]) {
            expect(screen.getByText(label)).toBeTruthy();
        }
        await click(labels.page);
        expect((await screen.findByTestId(TestId.Common.Switch)).getAttribute('data-checked')).toBe('false');
        await click(labels.menu);
        expect(screen.queryByText(en.vscodeTitle)).toBeNull();
        expect(publish).not.toHaveBeenCalled();
    });

    it('keeps focus inside permissions on a failed read, rejected edit and explicit reload', async () => {
        const { publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(labels.examples.permissionsFailure);
        await click(en.permissions);
        expect(await screen.findByText(en.permissionsLoadFailed)).toBe(document.activeElement);
        await click(en.retry);
        expect(await screen.findByRole('switch', { checked: true })).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole('dialog', { name: en.permissions }));
        await click(en.cancel);
        await click(labels.scenario);
        await click(labels.examples.rejected);
        await click(en.permissions);
        fireEvent.click(await screen.findByRole('switch', { checked: true }));
        await click(en.save);
        expect(await screen.findByText(en.permissionsSaveFailed)).toBe(document.activeElement);
        expect(screen.getByRole('switch', { checked: false })).toHaveProperty('disabled', true);
        await click(en.permissionsReload);
        expect(await screen.findByRole('switch', { checked: true })).toHaveProperty('disabled', false);
        expect(document.activeElement).toBe(screen.getByRole('dialog', { name: en.permissions }));
        expect(screen.getByRole('button', { name: en.save })).toHaveProperty('disabled', true);
        expect(publish).not.toHaveBeenCalled();
    });

    it('keeps a rejected ownership confirmation local through reload, confirmation and save', async () => {
        const { runtime, publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(labels.examples.confirmationFailure);
        const requests = vi.spyOn(runtime.api, 'request');
        await click(en.permissions);
        for (const rejected of [true, false]) {
            expect(screen.getByRole('button', { name: en.permissionsConfirm })).toHaveProperty('disabled', true);
            fireEvent.click(screen.getByRole('radio', { name: /Git.*old/ }));
            await click(en.permissionsConfirm);
            if (rejected) {
                expect(screen.getByText(en.permissionsSaveFailed)).toBe(document.activeElement);
                await click(en.permissionsReload);
            }
        }
        expect(screen.queryByRole('radio')).toBeNull();
        fireEvent.click(screen.getByRole('switch'));
        await click(en.save);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('manager/permissions'))).toHaveLength(5);
        expect(publish).not.toHaveBeenCalled();
    });

    it('keeps destructive actions conditional on a main repository and explicit target selection', async () => {
        const { publish } = await setup();
        const requests = vi.spyOn(globalThis, 'fetch');
        await click(en.worktreeDelete);
        expect(screen.getByRole('button', { name: en.worktreeDeleteAction })).toHaveProperty('disabled', true);
        await click(en.cancel);
        await click(labels.scenario);
        await click(labels.examples.linked);
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        await click(labels.scenario);
        await click(labels.examples.locked);
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        await click(en.worktreeTitle);
        fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${en.worktreeOpen}`) }));
        await click(en.worktreeOpenDirectory);
        await click('main (D:\\Git\\worktrees\\main)');
        expect(screen.getByRole('button', { name: en.worktreeOpenAction })).toHaveProperty('disabled', false);
        await click(en.worktreeOpenAction);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('worktree/prepare'))).toHaveLength(1);
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('worktree/delete'))).toHaveLength(0);
        await click(labels.scenario);
        await click(labels.examples.empty);
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        await click(en.worktreeTitle);
        expect(await screen.findByText(en.worktreeNoBranches)).toBeTruthy();
        expect(publish).not.toHaveBeenCalled();
    });

    it('queues identical removal warnings separately for different worktrees', async () => {
        mountNotifications();
        const { publish } = await setup();
        await click(labels.scenario);
        await click(labels.examples.warning);
        const menu = screen.getByRole('button', { expanded: true });
        const remove = async (label: string) => {
            await click(en.worktreeDelete);
            await click(en.worktreeCheckout);
            await click(label);
            await click(en.worktreeDeleteAction);
        };
        await remove('main (D:\\Git\\worktrees\\main)');
        expect(menu.getAttribute('aria-expanded')).toBe('false');
        await act(async () => {
            fireEvent.click(menu);
        });
        await remove(`${en.worktreeDetached} (D:\\Git\\worktrees\\detached)`);
        const warning = en.worktreeWorkspaceDeleteFailed;
        expect(screen.getByText(warning, { exact: false }).textContent).toBe(
            `Worktree main deleted.\n${warning}\nD:\\Git\\worktrees\\main`
        );
        await click('More: 1');
        expect(screen.getByText(warning, { exact: false }).textContent).toBe(`Worktree D:\\Git\\worktrees\\detached deleted.\n${warning}`);
        expect(publish).toHaveBeenCalledTimes(2);
    });

    it.each([
        [labels.examples.dirty, 'Could not delete worktree main: local changes found.'],
        [labels.examples.changed, en.worktreeChanged],
        [labels.examples.ownershipConflict, en.worktreeOwnershipConflict],
        [labels.examples.mergeConflict, en.worktreeMergeConflict]
    ])('keeps the selected tree in the dialog on %s', async (example, reason) => {
        mountNotifications();
        const { publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(example);
        await click(en.worktreeDelete);
        await click(en.worktreeCheckout);
        const tree = 'main (D:\\Git\\worktrees\\main)';
        await click(tree);
        if (example === labels.examples.mergeConflict) {
            fireEvent.click(screen.getByLabelText(en.worktreeMergeFirst));
            await click(en.worktreeMergeInto);
            await click('feature/free');
        }
        await click(en.worktreeDeleteAction);
        expect(await screen.findByText(reason, { exact: false })).toBeTruthy();
        expect(screen.getByText(tree)).toBeTruthy();
        expect(screen.getByRole('button', { name: en.worktreeDeleteAction })).toHaveProperty('disabled', false);
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error', source: 'Workspace Manager' }));
    });

    it.each([
        [labels.examples.removal, 'success', 'Worktree feature/search deleted.'],
        [labels.examples.warning, 'warning', 'Worktree deleted, but branch feature/search remains.'],
        [
            labels.examples.bothWarnings,
            'warning',
            `Worktree deleted, but branch feature/search remains.\n${en.worktreeWorkspaceDeleteFailed}`
        ],
        [labels.examples.dirty, 'error', 'Could not delete worktree feature/search: local changes found.']
    ])('publishes one complete result for %s', async (example, severity, text) => {
        mountNotifications();
        const { runtime, publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(example);
        await click(en.worktreeDelete);
        await click(en.worktreeCheckout);
        const path = 'D:\\Git\\worktrees\\search';
        await click(`feature/search (${path})`);
        fireEvent.click(screen.getByLabelText(en.worktreeDeleteBranch));
        const requests = vi.spyOn(runtime.api, 'request');
        expect(publish).not.toHaveBeenCalled();
        await click(en.worktreeDeleteAction);
        expect(requests).toHaveBeenCalledTimes(1);
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity, source: 'Workspace Manager' }));
        expect(screen.getByRole(severity === 'error' ? 'alert' : 'status').textContent).toBe(`${text}\n${path}`);
        expect(Boolean(screen.queryByRole('dialog'))).toBe(severity === 'error');
    });

    it.each([401, 403, 409])('reports a denied deletion once and retries with the same selection (HTTP %i)', async status => {
        mountNotifications();
        const { runtime, publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(status === 403 ? labels.examples.deleteDenied : labels.examples.removal);
        await click(en.worktreeDelete);
        await click(en.worktreeCheckout);
        const path = 'D:\\Git\\worktrees\\search';
        const tree = `feature/search (${path})`;
        await click(tree);
        fireEvent.click(screen.getByLabelText(en.worktreeDeleteBranch));
        const requests = vi.spyOn(runtime.api, 'request');
        if (status === 401) requests.mockResolvedValueOnce(new Response(null, { status }));
        if (status === 409)
            requests.mockResolvedValueOnce(Response.json({ ok: false, code: 'accessDenied', detail: 'private' }, { status }));
        await click(en.worktreeDeleteAction);
        expect(requests).toHaveBeenCalledTimes(1);
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error', source: 'Workspace Manager' }));
        expect(screen.getByRole('alert').textContent).toBe(`Could not delete worktree feature/search. Check your permissions.\n${path}`);
        await click('Dismiss notification');
        expect(screen.getByText(tree)).toBeTruthy();
        expect(screen.getByLabelText(en.worktreeDeleteBranch)).toHaveProperty('checked', true);
        expect(screen.getByRole('button', { name: en.worktreeDeleteAction })).toHaveProperty('disabled', false);
        await click(en.worktreeDeleteAction);
        expect(requests).toHaveBeenCalledTimes(2);
        expect(requests.mock.calls[1]).toEqual(requests.mock.calls[0]);
        expect(publish).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('status').textContent).toBe(`Worktree feature/search deleted.\n${path}`);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('keeps the branch available for another worktree after a partial deletion', async () => {
        mountNotifications();
        await setup();
        await click(labels.scenario);
        await click(labels.examples.warning);
        await click(en.worktreeDelete);
        await click(en.worktreeCheckout);
        await click('main (D:\\Git\\worktrees\\main)');
        fireEvent.click(screen.getByLabelText(en.worktreeDeleteBranch));
        await click(en.worktreeDeleteAction);
        expect(await screen.findByText('Worktree deleted, but branch main remains.', { exact: false })).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { expanded: false }));
        });
        await click(en.worktreeTitle);
        fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${en.worktreeExisting}`) }));
        await click(en.worktreeFreeBranch);
        expect(screen.getByRole('button', { name: 'main' })).toBeTruthy();
    });

    it('retries Git inspection in the dialog without publishing', async () => {
        const { runtime, publish } = await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(labels.examples.git);
        const requests = vi.spyOn(runtime.api, 'request');
        await click(en.worktreeTitle);
        expect(screen.getByText(en.worktreeGitMissing)).toBe(document.activeElement);
        await click(en.retry);
        expect(screen.getByText(en.worktreeGitMissing)).toBe(document.activeElement);
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('worktree/inspect'))).toHaveLength(2);
        expect(publish).not.toHaveBeenCalled();
    });

    it('uses the DSH directory flow and retries a session without preparing a second worktree', async () => {
        const { publish } = await setup();
        const requests = vi.spyOn(globalThis, 'fetch');
        await click(labels.scenario);
        await click(labels.examples.retry);
        await click(en.worktreeTitle);
        await click(en.browse);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(await screen.findByRole('button', { name: en.browse })).toBe(document.activeElement);
        await click(en.browse);
        await click(labels.pickFailure);
        expect(screen.getByText(en.worktreePickFailed)).toBe(document.activeElement);
        await click(en.browse);
        await click('D:\\Git\\worktrees');
        expect(screen.getByRole('button', { name: en.browse })).toBe(document.activeElement);
        fireEvent.change(screen.getByPlaceholderText(en.worktreeBranchExample), { target: { value: 'feature/demo' } });
        fireEvent.change(screen.getByPlaceholderText(en.worktreeFolderExample), { target: { value: 'demo' } });
        expect(screen.getByText('D:\\Git\\worktrees\\demo')).toBeTruthy();
        await click(en.worktreeCreate);
        expect(screen.getByText(en.worktreeSessionFailed)).toBe(document.activeElement);
        await click(en.worktreeRetryOpen);
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('worktree/prepare'))).toHaveLength(1);
        expect(screen.queryByTestId(TestId.Common.ModalCard)).toBeNull();
        expect(publish).not.toHaveBeenCalled();
    });

    it('cancels a VS Code selection without a launch or notification', async () => {
        const { checkRequests, menu, publish } = await vscodeExample(labels.examples.vscodeSlowChoice);
        await click(en.vscodeTitle);
        expect(screen.getByRole('dialog', { name: en.vscodeTitle })).toBe(document.activeElement);
        fireEvent.click(screen.getByRole('radio', { name: /plugins\.code-workspace/ }));
        await click(en.cancel);
        expect(document.activeElement).toBe(menu);
        checkRequests(1, 0);
        expect(publish).not.toHaveBeenCalled();
    });

    it.each([
        [labels.examples.vscodeFile, 'D:\\Git\\DSH\\plugins\\plugins.code-workspace'],
        [labels.examples.vscodeFolder, undefined]
    ] as const)('silently launches %s once per explicit command', async (example, workspaceFile) => {
        const { checkLaunch, checkRequests, publish, menu } = await vscodeExample(example);
        await click(en.vscodeTitle);
        reconnect();
        checkRequests(1, 1);
        checkLaunch(workspaceFile);
        fireEvent.click(menu);
        await click(en.vscodeTitle);
        checkRequests(2, 2);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(publish).not.toHaveBeenCalled();
    });

    it('reconnects only the VS Code overlay, not a permissions editor with unsaved changes', async () => {
        const { checkRequests, publish } = await vscodeExample(labels.examples.vscodeSlowSearch);
        await click(en.permissions);
        const toggle = await screen.findByRole('switch', { checked: true });
        fireEvent.click(toggle);
        reconnect();
        expect(screen.getByText(`${labels.reconnect} (1)`)).toBeTruthy();
        expect(screen.getByRole('switch', { checked: false })).toBe(toggle);
        checkRequests(0, 0);
        expect(publish).not.toHaveBeenCalled();
    });

    it('keeps one slow search across reconnects and lets the user cancel a second search', async () => {
        const { checkRequests, publish, menu } = await vscodeExample(labels.examples.vscodeSlowSearch);
        vi.useFakeTimers();
        fireEvent.click(screen.getByRole('button', { name: en.vscodeTitle }));
        await advance(Delay.Animation);
        reconnectDialog();
        checkRequests(1, 0);
        await advance(vscodeDelay - Delay.Animation);
        fireEvent.click(screen.getByRole('radio', { name: /tests\.workspace/ }));
        reconnectDialog();
        expect(screen.getByRole('radio', { name: /tests\.workspace/, checked: true })).toBeTruthy();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(menu);
        checkRequests(1, 0);
        fireEvent.click(menu);
        fireEvent.click(screen.getByRole('button', { name: en.vscodeTitle }));
        await advance(Delay.Animation);
        fireEvent.keyDown(document, { key: 'Escape' });
        await advance(vscodeDelay);
        expect(screen.queryByRole('dialog')).toBeNull();
        checkRequests(2, 0);
        expect(publish).not.toHaveBeenCalled();
    });

    it.each([labels.examples.vscodeSlowFolder, labels.examples.vscodeSlowFile, labels.examples.vscodeSlowChoice])(
        'does not replay %s on reconnect, Escape or navigation',
        async example => {
            const { runtime, page, publish, menu, checkLaunch, checkRequests } = await vscodeExample(example);
            const choose = example === labels.examples.vscodeSlowChoice;
            vi.useFakeTimers();
            fireEvent.click(screen.getByRole('button', { name: en.vscodeTitle }));
            await advance(Delay.Animation);
            if (choose) {
                checkRequests(1, 0);
                fireEvent.click(screen.getByRole('radio', { name: /tests\.workspace/ }));
                const open = screen.getByRole('button', { name: en.vscodeOpen });
                open.focus();
                fireEvent.click(open);
                expect(document.activeElement).toBe(screen.getByRole('dialog'));
            }
            reconnectDialog();
            if (choose) expect(screen.getByRole('button', { name: en.vscodeOpen })).toHaveProperty('disabled', true);
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(screen.getByRole('dialog')).toBeTruthy();
            checkRequests(1, 1);
            if (choose) checkLaunch('D:\\Git\\DSH\\plugins\\tests.workspace');
            await advance(vscodeDelay);
            expect(document.activeElement).toBe(menu);
            vi.useRealTimers();
            reconnect();
            await click(labels.page);
            checkRequests(1, 1);
            page.rerender(<WorkspaceDemo runtime={runtime} locale="ru" theme="dark" />);
            expect(screen.getByText(`${demoLabels.ru.reconnect} (2)`)).toBeTruthy();
            await click(demoLabels.ru.settings);
            checkRequests(1, 1, 'ru');
            await click(demoLabels.ru.menu);
            checkRequests(1, 1, 'ru');
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(publish).not.toHaveBeenCalled();
        }
    );

    it.each([
        [labels.examples.vscodeLateSearch, en.vscodeDiscoverFailed],
        [labels.examples.vscodeLateLaunch, en.vscodeLaunchFailed]
    ])('reports %s once, keeps dismissal across tabs and allows a silent retry', async (example, reason) => {
        mountNotifications();
        const { runtime, page, publish, checkRequests } = await vscodeExample(example);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const search = example === labels.examples.vscodeLateSearch;
        vi.useFakeTimers();
        fireEvent.click(screen.getByRole('button', { name: en.vscodeTitle }));
        await advance(vscodeDelay - 1);
        reconnectDialog();
        checkRequests(1, search ? 0 : 1);
        expect(publish).not.toHaveBeenCalled();
        await advance(1);
        expect(screen.getByRole('alert').textContent).toBe(`${reason}\nD:\\Git\\DSH\\plugins${search ? '' : '\\plugins.code-workspace'}`);
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
        vi.useRealTimers();
        reconnect();
        await click(labels.settings);
        page.rerender(<WorkspaceDemo runtime={runtime} locale="ru" theme="dark" />);
        await click(demoLabels.ru.page);
        await click(demoLabels.ru.menu);
        checkRequests(1, search ? 0 : 1, 'ru');
        expect(screen.queryByRole('alert')).toBeNull();
        fireEvent.click(screen.getByRole('button', { expanded: false }));
        await click(ru.vscodeTitle);
        if (search) {
            fireEvent.click(screen.getByRole('radio', { name: /tests\.workspace/ }));
            await click(ru.vscodeOpen);
        }
        checkRequests(2, search ? 1 : 2, 'ru');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
    });

    it.each([
        [labels.examples.changed, en.vscodeTargetChanged],
        [labels.examples.vscodeDisabled, en.vscodeDisabled],
        [labels.examples.vscodeSearch, en.vscodeDiscoverFailed],
        [labels.examples.vscodeDenied, en.vscodeAccessDenied],
        [labels.examples.vscodeLaunch, en.vscodeLaunchFailed]
    ])('reports the reason once with the affected VS Code path for %s', async (example, message) => {
        mountNotifications();
        const { checkRequests, publish } = await vscodeExample(example);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const search = example === labels.examples.vscodeDenied || example === labels.examples.vscodeSearch;
        await click(en.vscodeTitle);
        if (!search) {
            expect(publish).not.toHaveBeenCalled();
            fireEvent.click(screen.getByRole('radio', { name: /tests\.workspace/ }));
            await click(en.vscodeOpen);
        }
        const path = search ? 'D:\\Git\\DSH\\plugins' : 'D:\\Git\\DSH\\plugins\\tests.workspace';
        expect(screen.getByRole('alert').textContent).toBe(`${message}\n${path}`);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error', source: 'Workspace Manager' }));
        checkRequests(1, search ? 0 : 1);
    });

    it.each(['__proto__', 'worktreeChanged', 'unexpected server detail'])('keeps an unrelated VS Code failure private: %s', async code => {
        mountNotifications();
        const { runtime, publish } = await setup();
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(runtime.api, 'request').mockResolvedValueOnce(Response.json({ ok: false, code, detail: 'private' }, { status: 409 }));
        await click(en.vscodeTitle);
        expect(screen.getByRole('alert').textContent).toBe(`${en.vscodeDiscoverFailed}\nD:\\Git\\DSH\\plugins`);
        expect(publish).toHaveBeenCalledTimes(1);
        expect(errors).toHaveBeenCalledExactlyOnceWith('[workspace-manager] vscodeDiscoverFailed');
    });

    it('routes VS Code failures to the shared queue and releases the command for a new attempt', async () => {
        mountNotifications();
        const { publish, checkRequests } = await vscodeExample(labels.examples.vscode);
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(en.vscodeTitle);
        checkRequests(1, 1);
        expect(screen.getByRole('alert').textContent).toBe(`${en.vscodeUnavailable}\nD:\\Git\\DSH\\plugins`);
        expect(errors).toHaveBeenCalledWith('[workspace-manager] vscodeUnavailable');
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
        await click('Dismiss notification');
        await click(labels.scenario);
        await click(labels.examples.normal);
        expect(screen.queryByText(`${labels.reconnect} (0)`)).toBeNull();
        await click(en.vscodeTitle);
        expect(screen.getByRole('button', { name: en.vscodeOpen })).toHaveProperty('disabled', true);
        fireEvent.click(screen.getByRole('radio', { name: /plugins\.code-workspace/ }));
        await click(en.vscodeOpen);
        checkRequests(2, 2);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(publish).toHaveBeenCalledTimes(1);
    });
});
