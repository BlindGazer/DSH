// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { focusWhilePressed, mockNoticeOverlap } from '../../dsh-core/test/utils/tests/mocks/noticeOverlap.ts';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { mountNotifications } from '../tests/utils/tests/mocks/notifications.tsx';
import { demoLabels } from './src/constants/localizations/demo.ts';
import { createDemoApi } from './src/demoApi.ts';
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
    const { startDemo } = await import('./src/runtime.ts');
    const network = vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected network access'));
    vi.stubGlobal('fetch', network);
    const runtime = startDemo();
    onTestFinished(() => {
        runtime.dispose();
        expect(network).not.toHaveBeenCalled();
    });
    const page = render(<WorkspaceDemo runtime={runtime} locale="en" theme="light" />);
    return { runtime, page };
}

afterEach(() => {
    cleanup();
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
    it('keeps one permissions editor across language and theme changes, restores focus and persists changes only in memory', async () => {
        const { runtime, page } = await setup();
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
        await setup();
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
    });

    it('distinguishes lost permission to edit folders from restricted session creation', async () => {
        await setup();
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
        const { runtime } = await setup();
        await click(labels.scenario);
        await click(labels.examples.settingsFailure);
        await click(en.save);
        const notice = screen.getByRole('complementary');
        expect(notice.textContent).toContain(en.globalSaveFailed);
        const save = screen.getByRole('button', { name: en.save });
        screen.getByRole('switch', { name: en.guard }).focus();
        const scroll = mockNoticeOverlap(notice, save);
        const retry = vi.spyOn(runtime.api, 'request');
        act(() => focusWhilePressed(save));
        expect(scroll).not.toHaveBeenCalled();
        await click(en.save);
        expect(scroll).toHaveBeenCalledTimes(1);
        expect(retry).toHaveBeenCalledTimes(1);
        expect(retry.mock.calls[0]?.[1]?.method).toBe('POST');
        expect(document.activeElement).toBe(save);
    });

    it('applies the VS Code toggle immediately, preserves the three directory switches and keeps native actions', async () => {
        await setup();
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
    });

    it('keeps focus inside permissions on a failed read, rejected edit and explicit reload', async () => {
        await setup();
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
    });

    it('keeps destructive actions conditional on a main repository and explicit target selection', async () => {
        await setup();
        await click(en.worktreeDelete);
        expect(screen.getByRole('button', { name: en.worktreeDelete })).toHaveProperty('disabled', true);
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
        await click(en.cancel);
        await click(labels.scenario);
        await click(labels.examples.empty);
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        await click(en.worktreeTitle);
        expect(await screen.findByText(en.worktreeNoBranches)).toBeTruthy();
    });

    it('queues identical removal warnings separately for different worktrees', async () => {
        mountNotifications();
        await setup();
        await click(labels.scenario);
        await click(labels.examples.warning);
        const menu = screen.getByRole('button', { expanded: true });
        const remove = async (label: string) => {
            await click(en.worktreeDelete);
            await click(en.worktreeCheckout);
            await click(label);
            await click(en.worktreeDelete);
        };
        await remove('main (D:\\Git\\worktrees\\main)');
        expect(menu.getAttribute('aria-expanded')).toBe('false');
        await act(async () => {
            fireEvent.click(menu);
        });
        await remove(`${en.worktreeDetached} (D:\\Git\\worktrees\\detached)`);
        const warning = en.worktreeWorkspaceDeleteFailed;
        expect(screen.getByText(warning, { exact: false }).textContent).toBe(`${warning}\nD:\\Git\\worktrees\\main`);
        await click('More: 1');
        expect(screen.getByText(warning, { exact: false }).textContent).toBe(`${warning}\nD:\\Git\\worktrees\\detached`);
    });

    it.each([
        [labels.examples.dirty, en.worktreeDirty],
        [labels.examples.changed, en.worktreeChanged],
        [labels.examples.ownershipConflict, en.worktreeOwnershipConflict],
        [labels.examples.mergeConflict, en.worktreeMergeConflict]
    ])('keeps the selected tree in the dialog on %s', async (example, reason) => {
        mountNotifications();
        await setup();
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
        await click(en.worktreeDelete);
        expect(await screen.findByText(reason, { exact: false })).toBeTruthy();
        expect(screen.getByText(tree)).toBeTruthy();
        expect(screen.getByRole('button', { name: en.worktreeDelete })).toHaveProperty('disabled', false);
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
        await click(en.worktreeDelete);
        expect(await screen.findByText(en.worktreeBranchDeleteFailed, { exact: false })).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { expanded: false }));
        });
        await click(en.worktreeTitle);
        fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${en.worktreeExisting}`) }));
        await click(en.worktreeFreeBranch);
        expect(screen.getByRole('button', { name: 'main' })).toBeTruthy();
    });

    it('uses the DSH directory flow and retries a session without preparing a second worktree', async () => {
        await setup();
        const requests = vi.spyOn(globalThis, 'fetch');
        await click(labels.scenario);
        await click(labels.examples.retry);
        await click(en.worktreeTitle);
        await click(en.browse);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(await screen.findByRole('button', { name: en.browse })).toBe(document.activeElement);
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
    });

    it.each([
        [labels.examples.vscodeFile, en.vscodeOpened],
        [labels.examples.vscodeFolder, en.vscodeOpened],
        [labels.examples.vscodeSearch, en.vscodeDiscoverFailed]
    ])('handles %s without a file chooser', async (example, message) => {
        mountNotifications();
        await setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(example);
        await click(en.vscodeTitle);
        expect(await screen.findByText(message, { exact: false })).toBeTruthy();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('routes VS Code failures to the shared queue and releases the command for a new attempt', async () => {
        mountNotifications();
        await setup();
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await click(labels.scenario);
        await click(labels.examples.vscode);
        await click(en.vscodeTitle);
        expect(await screen.findByText(en.vscodeErrorTitle)).toBeTruthy();
        expect(screen.getByText(/Install VS Code/).textContent).toContain('D:\\Git\\DSH\\plugins');
        expect(errors).toHaveBeenCalledWith('[workspace-manager] vscodeUnavailable');
        await click('Dismiss notification');
        await click(labels.scenario);
        await click(labels.examples.normal);
        await click(en.vscodeTitle);
        expect(screen.getByRole('button', { name: en.vscodeOpen })).toHaveProperty('disabled', true);
        fireEvent.click(screen.getByRole('radio', { name: /plugins\.code-workspace/ }));
        await click(en.vscodeOpen);
        expect(screen.getByText(en.vscodeOpened)).toBeTruthy();
    });
});
