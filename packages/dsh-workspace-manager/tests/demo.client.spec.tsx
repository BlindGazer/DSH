// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { demoLabels } from '../demo/src/constants/localizations/demo.ts';
import { createDemoApi } from '../demo/src/demoApi.ts';
import { startDemo } from '../demo/src/runtime.ts';
import { WorkspaceDemo } from '../demo/src/WorkspaceDemo.tsx';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { mountNotifications } from './utils/tests/mocks/notifications.tsx';

const labels = demoLabels.en;

function setup() {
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
});

async function click(name: string) {
    const control = await screen.findByRole('button', { name });
    await act(async () => { fireEvent.click(control); });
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
        'relative', 'D:folder', '/tmp/../other', '/tmp/\0', 'D:\\work\\..', 'D:\\work\\CON',
        '\\demo.invalid\\share', '\\\\demo.invalid', '\\\\demo.invalid\\', '\\\\?\\C:\\work', '\\\\.\\device',
        `${share}\\..\\other`, `${share}\\bad:name`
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
        const { runtime, page } = setup();
        expect(runtime.slots.filter(slot => slot.name === 'plugins.bundle.config')).toMatchObject([{ key: '@kalex/dsh-workspace-manager' }]);
        const menu = screen.getByTitle(labels.menu);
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

    it('applies the VS Code toggle immediately, preserves the three directory switches and keeps native actions', async () => {
        setup();
        await click(labels.page);
        const toggle = await screen.findByTestId(TestId.Common.Switch);
        await waitFor(() => expect(toggle).toHaveProperty('disabled', false));
        await act(async () => { fireEvent.click(toggle); });
        await click(labels.settings);
        expect(await screen.findAllByTestId(TestId.Common.Switch)).toHaveLength(3);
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

    it('keeps destructive actions conditional on a main repository and explicit target selection', async () => {
        setup();
        await click(en.worktreeDelete);
        expect(screen.getByRole('button', { name: en.worktreeDelete })).toHaveProperty('disabled', true);
        await click(en.cancel);
        await click(labels.scenario);
        await click(labels.examples.linked);
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        await click(labels.scenario);
        await click(labels.examples.empty);
        expect(screen.queryByText(en.worktreeDelete)).toBeNull();
        await click(en.worktreeTitle);
        expect(await screen.findByText(en.worktreeNoBranches)).toBeTruthy();
    });

    it('queues identical removal warnings separately for different worktrees', async () => {
        mountNotifications();
        setup();
        await click(labels.scenario);
        await click(labels.examples.warning);
        const menu = screen.getByTitle(labels.menu);
        const remove = async (label: string) => {
            await click(en.worktreeDelete);
            await click(en.worktreeCheckout);
            await click(label);
            await click(en.worktreeDelete);
        };
        await remove('main (D:\\Git\\worktrees\\main)');
        expect(menu.getAttribute('aria-expanded')).toBe('false');
        await act(async () => { fireEvent.click(menu); });
        await remove(`${en.worktreeDetached} (D:\\Git\\worktrees\\detached)`);
        const warning = en.worktreeWorkspaceDeleteFailed;
        expect(screen.getByText(warning, { exact: false }).textContent).toBe(`${warning}\nD:\\Git\\worktrees\\main`);
        await click('More: 1');
        expect(screen.getByText(warning, { exact: false }).textContent).toBe(`${warning}\nD:\\Git\\worktrees\\detached`);
    });

    it('uses the DSH directory flow and retries a session without preparing a second worktree', async () => {
        setup();
        const requests = vi.spyOn(globalThis, 'fetch');
        await click(labels.scenario);
        await click(labels.examples.retry);
        await click(en.worktreeTitle);
        await click(en.browse);
        await click('D:\\Git\\worktrees');
        fireEvent.change(screen.getByPlaceholderText(en.worktreeBranchExample), { target: { value: 'feature/demo' } });
        fireEvent.change(screen.getByPlaceholderText(en.worktreeFolderExample), { target: { value: 'demo' } });
        expect(screen.getByText('D:\\Git\\worktrees\\demo')).toBeTruthy();
        await click(en.worktreeCreate);
        expect(screen.getByText(en.worktreeSessionFailed)).toBeTruthy();
        await click(en.worktreeRetryOpen);
        expect(requests.mock.calls.filter(([url]) => String(url).endsWith('worktree/prepare'))).toHaveLength(1);
        expect(screen.queryByTestId(TestId.Common.ModalCard)).toBeNull();
    });

    it('routes VS Code failures to the shared queue and releases the command for a new attempt', async () => {
        mountNotifications();
        setup();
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
