// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import styles from '../src/client/features/vscode/VscodeOverlay.module.scss';
import type * as Api from '../src/client/worktreeApi.ts';
import { en } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { VscodeDiscovery } from '../src/shared/models/Vscode.ts';

const api = '../src/client/worktreeApi.ts';
const notifications = '../src/client/workspaceNotice.ts';
const target = { workspaceId: 'repo', path: '/repo', displayTitle: 'Repo' };
const alpha = '/repo/alpha.code-workspace';
const beta = '/repo/nested/beta.code-workspace';
const escape = () => fireEvent.keyDown(document, { key: 'Escape' });

async function setup(files: string[]) {
    vi.resetModules();
    const discoverVscode = vi.fn<typeof Api.discoverVscode>().mockResolvedValue({ targetToken: 'discovery', workspaceFiles: files });
    const launchVscode = vi.fn<typeof Api.launchVscode>().mockResolvedValue(undefined);
    const notice = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.doMock(api, () => ({ discoverVscode, launchVscode }));
    vi.doMock(notifications, () => ({ workspaceNotice: notice }));
    const { VscodeOverlay } = await import('../src/client/features/vscode/VscodeOverlay.tsx');
    const { createVscodeWorkflow } = await import('../src/client/features/vscode/services/vscodeWorkflow.ts');
    const denial = vi.fn<Parameters<typeof createVscodeWorkflow>[0]>();
    const workflow = createVscodeWorkflow(denial);
    onTestFinished(workflow.dispose);
    const mount = () => render(<StrictMode><VscodeOverlay workflow={workflow} t={key => en[key]} /></StrictMode>);
    const start = () => act(async () => workflow.start(target));
    function choice() {
        const view = workflow.getSnapshot();
        if (view?.kind !== 'choose') throw new Error('Expected a workspace file choice');
        return view;
    }
    return { discoverVscode, launchVscode, notice, log, denial, workflow, mount, start, choice };
}

afterEach(() => {
    cleanup();
    vi.doUnmock(api);
    vi.doUnmock(notifications);
    vi.resetModules();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it.each([[], [alpha]].map(files => ({ files })))('opens $files once per command, never on StrictMode mount or navigation', async ({ files }) => {
    vi.useFakeTimers();
    const { discoverVscode, launchVscode, mount, start, workflow, notice } = await setup(files);
    const first = mount();
    const second = mount();
    expect(discoverVscode).not.toHaveBeenCalled();
    const updates = vi.fn();
    const detach = workflow.subscribe(updates);
    await start();
    first.unmount();
    second.unmount();
    mount();
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(updates).not.toHaveBeenCalled();
    detach();
    expect(discoverVscode).toHaveBeenCalledExactlyOnceWith('repo', expect.any(AbortSignal));
    expect(launchVscode).toHaveBeenCalledExactlyOnceWith('repo', 'discovery', files[0]);
    expect(screen.queryByTestId(TestId.Common.ModalBackdrop)).toBeNull();
    await start();
    expect(discoverVscode).toHaveBeenCalledTimes(2);
    expect(launchVscode).toHaveBeenCalledTimes(2);
    expect(notice).not.toHaveBeenCalled();
});

it('retains the choice across remounts and submits only one discovered file', async () => {
    const { discoverVscode, launchVscode, mount, start, choice, notice } = await setup([alpha, beta]);
    const launch = Promise.withResolvers<void>();
    launchVscode.mockReturnValue(launch.promise);
    const first = mount();
    await start();
    const selected = screen.getByRole('radio', { name: /beta\.code-workspace/ });
    expect(selected.closest(`.${styles.files}`)).not.toBeNull();
    choice().setSelection('/repo/elsewhere');
    choice().submit();
    expect(launchVscode).not.toHaveBeenCalled();
    fireEvent.click(selected);
    first.unmount();
    const second = mount();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /beta\.code-workspace/ }).checked).toBe(true);
    const submit = choice().submit;
    fireEvent.click(screen.getByRole('button', { name: en.vscodeOpen }));
    submit();
    escape();
    second.unmount();
    mount();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.vscodeOpen }).disabled).toBe(true);
    expect(choice().isLaunching).toBe(true);
    await act(async () => launch.resolve());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(launchVscode).toHaveBeenCalledExactlyOnceWith('repo', 'discovery', beta);
    expect(discoverVscode).toHaveBeenCalledTimes(1);
    expect(notice).not.toHaveBeenCalled();
});

it('ignores callbacks from a cancelled choice even when reopening the same target', async () => {
    const { mount, start, choice, launchVscode, notice } = await setup([alpha, beta]);
    mount();
    await start();
    const cancelled = choice();
    fireEvent.click(screen.getByRole('button', { name: en.cancel }));
    await start();
    act(() => choice().setSelection(beta));
    cancelled.setSelection(alpha);
    cancelled.submit();
    cancelled.close();
    expect(choice().selection).toBe(beta);
    escape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(launchVscode).not.toHaveBeenCalled();
    expect(notice).not.toHaveBeenCalled();
});

it('preserves the original 300 ms deadline across search, automatic launch and remount', async () => {
    vi.useFakeTimers();
    const { discoverVscode, launchVscode, mount, start, notice } = await setup([]);
    const discovery = Promise.withResolvers<VscodeDiscovery>();
    const launch = Promise.withResolvers<void>();
    discoverVscode.mockReturnValue(discovery.promise);
    launchVscode.mockReturnValue(launch.promise);
    const first = mount();
    await start();
    await start();
    await act(async () => vi.advanceTimersByTimeAsync(250));
    first.unmount();
    await act(async () => discovery.resolve({ targetToken: 'search', workspaceFiles: [] }));
    const second = mount();
    await act(async () => vi.advanceTimersByTimeAsync(49));
    expect(screen.queryByTestId(TestId.Common.ModalBackdrop)).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const card = screen.getByRole('dialog', { name: en.vscodeOpening });
    expect(document.activeElement).toBe(card);
    expect(card.matches(`.${styles.pendingCard}`)).toBe(true);
    expect(card.closest(`.dsh-core-root.${styles.root}`)).not.toBeNull();
    expect(card.querySelector(`.${styles.progress}`)?.textContent?.trim()).toBe(en.vscodeOpening);
    second.unmount();
    mount();
    escape();
    await start();
    expect(screen.getByRole('dialog')).toBe(document.activeElement);
    await act(async () => launch.resolve());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(discoverVscode).toHaveBeenCalledTimes(1);
    expect(launchVscode).toHaveBeenCalledExactlyOnceWith('repo', 'search', undefined);
    expect(notice).not.toHaveBeenCalled();
});

it.each([true, false])('aborts a pending search and ignores its late response (failure: %s)', async failure => {
    vi.useFakeTimers();
    const { discoverVscode, launchVscode, mount, start, choice, notice } = await setup([alpha, beta]);
    const discovery = Promise.withResolvers<VscodeDiscovery>();
    discoverVscode.mockReturnValueOnce(discovery.promise);
    const first = mount();
    await start();
    await act(async () => vi.advanceTimersByTimeAsync(300));
    first.unmount();
    mount();
    expect(screen.getByRole('dialog', { name: en.vscodeOpening })).toBe(document.activeElement);
    escape();
    expect(discoverVscode.mock.calls[0]?.[1]?.aborted).toBe(true);
    await start();
    await act(async () => {
        if (failure) discovery.reject(new Error('stale'));
        else discovery.resolve({ workspaceFiles: [alpha], targetToken: 'old' });
    });
    expect(discoverVscode).toHaveBeenCalledTimes(2);
    expect(choice().files).toEqual([alpha, beta]);
    expect(launchVscode).not.toHaveBeenCalled();
    expect(notice).not.toHaveBeenCalled();
});

it.each([
    { files: [], search: true, reason: 'vscodeDiscoverFailed', path: target.path },
    { files: [], search: false, reason: 'vscodeLaunchFailed', path: target.path },
    { files: [alpha], search: false, reason: 'vscodeLaunchFailed', path: alpha },
    { files: [alpha, beta], search: false, reason: 'vscodeTargetChanged', path: beta }
])('reports $reason for $path once without an overlay and allows retry', async ({ files, search, reason, path }) => {
    const { mount, start, launchVscode, discoverVscode, notice, log, choice } = await setup(files);
    const pending = Promise.withResolvers<never>();
    if (search) discoverVscode.mockReturnValueOnce(pending.promise);
    else launchVscode.mockReturnValueOnce(pending.promise);
    const first = mount();
    await start();
    if (files.length > 1) act(() => {
        choice().setSelection(beta);
        choice().submit();
    });
    first.unmount();
    await act(async () => pending.reject(Object.assign(new Error('private details'), { code: files.length > 1 ? 'workspaceFileMissing' : 'vscodeFailed' })));
    mount();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(launchVscode).toHaveBeenCalledTimes(search ? 0 : 1);
    await start();
    if (files.length > 1) await act(async () => {
        choice().setSelection(alpha);
        choice().submit();
    });
    expect(discoverVscode).toHaveBeenCalledTimes(2);
    expect(launchVscode).toHaveBeenCalledTimes(search ? 1 : 2);
    expect(notice).toHaveBeenCalledExactlyOnceWith('error', reason, { path });
    expect(log).toHaveBeenCalledExactlyOnceWith(`[workspace-manager] ${reason}`);
});

it.each(['vscodeAccessDenied', 'vscodeDisabled'] as const)('checks %s at command time and again before launch', async reason => {
    const { denial, start, discoverVscode, launchVscode, notice } = await setup([alpha]);
    denial.mockReturnValue(reason);
    await start();
    expect(discoverVscode).not.toHaveBeenCalled();
    expect(notice).not.toHaveBeenCalled();
    denial.mockReturnValueOnce(undefined);
    await start();
    expect(discoverVscode).toHaveBeenCalledTimes(1);
    expect(launchVscode).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledExactlyOnceWith('error', reason, { path: alpha });
});

it.each([true, false])('releases timers, rejects stale commands and ignores responses after disposal (search: %s)', async search => {
    vi.useFakeTimers();
    const { workflow, start, launchVscode, discoverVscode, notice } = await setup([]);
    const pending = Promise.withResolvers<never>();
    if (search) discoverVscode.mockReturnValueOnce(pending.promise);
    else launchVscode.mockReturnValueOnce(pending.promise);
    const before = vi.getTimerCount();
    await start();
    workflow.dispose();
    workflow.dispose();
    expect(vi.getTimerCount()).toBe(before);
    await start();
    await act(async () => pending.reject(new Error('disposed')));
    expect(discoverVscode.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(discoverVscode).toHaveBeenCalledTimes(1);
    expect(launchVscode).toHaveBeenCalledTimes(search ? 0 : 1);
    expect(notice).not.toHaveBeenCalled();
    expect(workflow.getSnapshot()).toBeUndefined();
});
