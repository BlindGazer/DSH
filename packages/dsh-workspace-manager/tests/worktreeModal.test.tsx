// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeleteWorktreeModal } from '../src/client/features/worktree/DeleteWorktreeModal.tsx';
import { WorktreeModal, type WorktreeModalProps } from '../src/client/features/worktree/WorktreeModal.tsx';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { mountNotifications } from './utils/tests/mocks/notifications.tsx';
import type { WorktreeInspection } from '../src/shared/models/Worktree.ts';

import { inspectWorktrees, prepareWorktree } from '../src/client/worktreeApi.ts';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function repository(overrides: Partial<WorktreeInspection> = {}): WorktreeInspection {
    return {
        targetToken: 'inspection',
        currentBranch: 'main',
        isLinkedWorktree: false,
        defaultBasePath: '/projects/repo-worktrees',
        branches: ['main', 'feature', 'busy'],
        occupiedBranches: ['main', 'busy'],
        checkouts: [{ path: '/projects/repo-worktrees/detached', branch: null }],
        ...overrides
    };
}

function renderDialog(overrides: Partial<WorktreeModalProps> = {}) {
    const props = {
        target: { workspaceId: 'project', displayTitle: 'Project', path: '/projects/repo' },
        t: key => ru[key],
        inspect: vi.fn<WorktreeModalProps['inspect']>().mockResolvedValue(repository()),
        prepare: vi.fn<WorktreeModalProps['prepare']>().mockResolvedValue('/prepared'),
        openSession: vi.fn<WorktreeModalProps['openSession']>().mockResolvedValue(undefined),
        pick: vi.fn<WorktreeModalProps['pick']>().mockResolvedValue('/selected'),
        onClose: vi.fn(),
        ...overrides
    } satisfies WorktreeModalProps;
    return { ...render(<WorktreeModal {...props} />), ...props };
}

it.each([undefined, null, 'false'])('rejects an ambiguous repository type before offering deletion: %j', async isLinkedWorktree => {
    const data = repository();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, repository: { ...data, isLinkedWorktree, deletableCheckouts: data.checkouts } })));
    await expect(inspectWorktrees('project')).rejects.toThrow('Invalid worktree repository');
});

const registered = { path: '/registered', branch: 'main' };
it.each([
    { reason: 'unregistered', deletableCheckouts: [{ ...registered, path: '/other' }] },
    { reason: 'branch changed', deletableCheckouts: [{ ...registered, branch: null }] },
    { reason: 'duplicate', deletableCheckouts: [registered, registered] }
])('rejects an inconsistent deletion target: $reason', async ({ deletableCheckouts }) => {
    const data = repository({ checkouts: [registered], deletableCheckouts });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, repository: data })));
    await expect(inspectWorktrees('project')).rejects.toThrow('Invalid worktree repository');
});

it('shows an inspection error for an incomplete success response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true })));
    renderDialog({ inspect: signal => inspectWorktrees('project', signal) });
    expect(await screen.findByText(ru.worktreeInspectFailed)).toBeTruthy();
    expect(screen.queryByText(ru.worktreeMode)).toBeNull();
});

it.each([{}, { path: ' ' }, { path: 42 }])('shows a preparation error for an invalid success response: %j', async result => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, ...result })));
    const { openSession } = renderDialog({ prepare: (selection, token) => prepareWorktree('project', selection, token) });
    await screen.findByRole('button', { name: ru.worktreeSourceBranch });
    fillNewBranch();
    fireEvent.click(button(ru.worktreeCreate));
    expect(await screen.findByText(ru.worktreeGitFailed)).toBeTruthy();
    expect(openSession).not.toHaveBeenCalled();
});

function button(name: string) {
    return screen.getByRole('button', { name });
}

function type(name: string, value: string) {
    const label = name === ru.worktreeBasePath ? name : `${name} ${ru.worktreeRequired}`;
    fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
}

function fillNewBranch(): void {
    type(ru.worktreeBranchName, 'feature/new');
    type(ru.worktreeFolderName, 'feature-new');
}

it('focuses the dialog, keeps all modes in one vertical group and restores focus to the caller', async () => {
    render(<button type="button">Caller</button>);
    const caller = button('Caller');
    caller.focus();
    const { unmount } = renderDialog();
    await screen.findByText(ru.worktreeMode);
    expect(document.activeElement).toBe(screen.getByTestId(TestId.Common.ModalCard));
    const modes = screen.getAllByRole('radio');
    expect(modes.map(item => item.getAttribute('value'))).toEqual(['new', 'existing', 'open']);
    expect(modes.every(item => item.closest('fieldset')?.dataset.layout === 'vertical')).toBe(true);
    expect(modes.filter(item => item.matches(':checked'))).toHaveLength(1);
    expect(screen.getByPlaceholderText(ru.worktreeFolderExample)).toHaveProperty('required', true);
    expect(screen.getByPlaceholderText(ru.worktreeBranchExample)).toHaveProperty('required', true);
    expect(button('Обзор')).toBeTruthy();
    expect(en.browse).toBe('Browse');
    type(ru.worktreeBasePath, '');
    expect(screen.getByText(ru.worktreeBasePathHint)).toBeTruthy();
    type(ru.worktreeBasePath, 'D:/projects/');
    type(ru.worktreeFolderName, '../bad');
    expect(screen.getByText(ru.worktreeInvalidFolder)).toBeTruthy();
    type(ru.worktreeFolderName, 'search');
    expect(screen.getByText('D:\\projects\\search')).toBeTruthy();
    expect(button(ru.worktreeCreate)).toHaveProperty('disabled', true);
    unmount();
    expect(document.activeElement).toBe(caller);
});

it('blocks creation for folder names rejected by the host until the name is corrected', async () => {
    const { prepare } = renderDialog();
    await screen.findByText(ru.worktreeMode);
    type(ru.worktreeBranchName, 'feature/new');
    for (const name of ['/bad', 'bad\\name', 'bad:name', 'foo?', 'CON', 'CoN.txt', 'LPT1', 'trailing.', 'trailing ']) {
        type(ru.worktreeFolderName, name);
        expect(screen.getByText(ru.worktreeInvalidFolder)).toBeTruthy();
        expect(button(ru.worktreeCreate)).toHaveProperty('disabled', true);
        fireEvent.click(button(ru.worktreeCreate));
    }
    expect(prepare).not.toHaveBeenCalled();
    type(ru.worktreeFolderName, 'feature-new');
    expect(screen.queryByText(ru.worktreeInvalidFolder)).toBeNull();
    expect(button(ru.worktreeCreate)).toHaveProperty('disabled', false);
    await act(async () => { fireEvent.click(button(ru.worktreeCreate)); });
    expect(prepare).toHaveBeenCalledOnce();
});

it('starts from the current branch and creates a session for the chosen destination', async () => {
    const props = renderDialog();
    await screen.findByRole('button', { name: ru.worktreeSourceBranch });
    expect(screen.getByText('Project')).toBeTruthy();
    expect(screen.getByLabelText(ru.worktreeSourceBranch)).toHaveProperty('textContent', 'main');
    expect(screen.getByDisplayValue('/projects/repo-worktrees')).toBeTruthy();
    expect(screen.getByText(ru.worktreeResultPathHint)).toBeTruthy();
    expect(button(ru.worktreeCreate)).toHaveProperty('disabled', true);

    fireEvent.click(button(ru.browse));
    await screen.findByDisplayValue('/selected');
    fillNewBranch();
    expect(screen.getByText('/selected/feature-new')).toBeTruthy();
    expect(screen.queryByText(ru.worktreeResultPathHint)).toBeNull();
    fireEvent.click(button(ru.worktreeCreate));

    await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
    expect(props.prepare).toHaveBeenCalledWith({
        mode: 'new', branch: 'feature/new', sourceBranch: 'main', basePath: '/selected', folderName: 'feature-new'
    }, 'inspection');
    expect(props.openSession).toHaveBeenCalledExactlyOnceWith('/prepared');
});

it('filters source branches and selects an origin branch with the keyboard', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, repository: repository({ remoteBranches: ['origin/release'] }) })));
    const { prepare } = renderDialog({ inspect: signal => inspectWorktrees('project', signal) });
    fireEvent.click(await screen.findByRole('button', { name: ru.worktreeSourceBranch }));
    const search = screen.getByPlaceholderText(ru.worktreeSearchBranch);
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByText(ru.worktreeNoBranchMatches)).toBeTruthy();
    fireEvent.change(search, { target: { value: ' RELEASE ' } });
    expect(screen.queryByRole('button', { name: 'feature' })).toBeNull();
    expect(button(`origin/release (${ru.worktreeRemoteBranch})`)).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    fillNewBranch();
    fireEvent.click(button(ru.worktreeCreate));
    await waitFor(() => expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ sourceBranch: 'origin/release', sourceRemote: true }), 'inspection'));
});

it('starts with no source selected on a detached HEAD and lists all local branches', async () => {
    renderDialog({ inspect: vi.fn().mockResolvedValue(repository({ currentBranch: null })) });
    await screen.findByText(ru.worktreeDetached);
    fillNewBranch();
    expect(button(ru.worktreeCreate)).toHaveProperty('disabled', true);

    fireEvent.click(button(ru.worktreeSourceBranch));
    fireEvent.click(button('busy'));

    expect(button(ru.worktreeCreate)).toHaveProperty('disabled', false);
});

it('closes the open branch select before closing the dialog on Escape', async () => {
    const { onClose } = renderDialog();
    const trigger = await screen.findByRole('button', { name: ru.worktreeSourceBranch });
    fillNewBranch();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const option = button('feature');
    act(() => option.focus());
    fireEvent.keyDown(option, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'feature' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByDisplayValue('feature/new')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
});

it('only offers free local branches in existing branch mode', async () => {
    const props = renderDialog();
    fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${ru.worktreeExisting}`) }));
    fireEvent.click(button(ru.worktreeFreeBranch));
    const branches = within(screen.getByTestId(TestId.Common.SelectMenu));
    expect(branches.queryByRole('button', { name: 'busy' })).toBeNull();
    expect(branches.queryByRole('button', { name: 'main' })).toBeNull();
    fireEvent.click(branches.getByRole('button', { name: 'feature' }));
    type(ru.worktreeFolderName, 'free-feature');
    fireEvent.click(button(ru.worktreeCreate));

    await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
    expect(props.prepare).toHaveBeenCalledWith({
        mode: 'existing', branch: 'feature', basePath: '/projects/repo-worktrees', folderName: 'free-feature'
    }, 'inspection');
});

it('finds an origin branch without a local counterpart in existing branch mode', async () => {
    const inspect = vi.fn<WorktreeModalProps['inspect']>().mockResolvedValue(repository({
        remoteBranches: ['origin/busy', 'origin/feature', 'origin/topic/release', 'upstream/topic/release']
    }));
    const { prepare } = renderDialog({ inspect });
    fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${ru.worktreeExisting}`) }));
    fireEvent.click(button(ru.worktreeFreeBranch));
    const search = screen.getByPlaceholderText(ru.worktreeSearchBranch);
    fireEvent.change(search, { target: { value: 'origin/' } });
    expect(screen.queryByRole('button', { name: /origin\/(busy|feature)/ })).toBeNull();
    fireEvent.click(button(`origin/topic/release (${ru.worktreeCreateLocalBranch})`));
    type(ru.worktreeFolderName, 'release');
    fireEvent.click(button(ru.worktreeCreate));
    await waitFor(() => expect(prepare).toHaveBeenCalledExactlyOnceWith({
        mode: 'existing', branch: 'topic/release', originBranch: 'origin/topic/release',
        basePath: '/projects/repo-worktrees', folderName: 'release'
    }, 'inspection'));
});

it('opens a detached worktree found by path without destination fields', async () => {
    const inspect = vi.fn<WorktreeModalProps['inspect']>().mockResolvedValue(repository({ remoteBranches: ['origin/not-a-worktree'] }));
    const props = renderDialog({ inspect });
    fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${ru.worktreeOpen}`) }));
    expect(screen.queryByRole('textbox', { name: ru.worktreeBasePath })).toBeNull();
    expect(button(ru.worktreeOpenAction)).toHaveProperty('disabled', true);
    fireEvent.click(button(ru.worktreeOpenDirectory));
    const search = screen.getByPlaceholderText(ru.worktreeSearchCheckout);
    fireEvent.change(search, { target: { value: 'origin/' } });
    expect(screen.getByText(ru.worktreeNoCheckoutMatches)).toBeTruthy();
    fireEvent.change(search, { target: { value: '/DETACHED' } });
    const checkoutLabel = `${ru.worktreeDetached} (/projects/repo-worktrees/detached)`;
    fireEvent.click(button(checkoutLabel));
    expect(button(ru.worktreeOpenDirectory).textContent).toContain(checkoutLabel);
    expect(button(ru.worktreeOpenAction)).toHaveProperty('disabled', false);
    expect(screen.queryByText('/projects/repo-worktrees/detached')).toBeNull();
    fireEvent.click(button(ru.worktreeOpenAction));

    await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
    expect(props.prepare).toHaveBeenCalledExactlyOnceWith({ mode: 'open', path: '/projects/repo-worktrees/detached' }, 'inspection');
    expect(props.openSession).toHaveBeenCalledExactlyOnceWith('/prepared');
});

it.each([
    [ru.worktreeNew, ru.worktreeNoBranches, ru.worktreeCreate],
    [ru.worktreeExisting, ru.worktreeNoFreeBranches, ru.worktreeCreate],
    [ru.worktreeOpen, ru.worktreeNoCheckouts, ru.worktreeOpenAction]
])('keeps %s blocked when no options are available', async (mode, emptyMessage, action) => {
    renderDialog({ inspect: vi.fn().mockResolvedValue(repository({ currentBranch: null, branches: [], checkouts: [] })) });
    fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${mode}`) }));
    expect(screen.getByText(emptyMessage)).toBeTruthy();
    expect(button(action)).toHaveProperty('disabled', true);
});

it('refreshes after a stale source error and preserves the editable draft', async () => {
    const inspect = vi.fn<WorktreeModalProps['inspect']>()
        .mockResolvedValueOnce(repository())
        .mockResolvedValueOnce(repository({ branches: ['main', 'busy'] }));
    const prepare = vi.fn<WorktreeModalProps['prepare']>().mockRejectedValue(Object.assign(new Error('raw Git detail'), { code: 'sourceMissing' }));
    renderDialog({ inspect, prepare });
    await screen.findByRole('button', { name: ru.worktreeSourceBranch });
    fireEvent.click(button(ru.worktreeSourceBranch));
    fireEvent.click(button('feature'));
    fillNewBranch();
    type(ru.worktreeBasePath, '/custom');
    fireEvent.click(button(ru.worktreeCreate));

    await screen.findByText(ru.worktreeSourceMissing);
    await waitFor(() => expect(screen.getByLabelText(ru.worktreeSourceBranch)).toHaveProperty('textContent', ru.worktreeSelectBranch));
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(screen.getByDisplayValue('feature/new')).toBeTruthy();
    expect(screen.getByText('/custom/feature-new')).toBeTruthy();
    expect(screen.queryByText('raw Git detail')).toBeNull();
    expect(button(ru.worktreeCreate)).toHaveProperty('disabled', true);
});

it('focuses a rejected branch message and clears it when editing or changing mode without losing the draft', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const prepare = vi.fn<WorktreeModalProps['prepare']>().mockRejectedValue(Object.assign(new Error('private detail'), { code: 'invalidBranch' }));
    renderDialog({ prepare });
    await screen.findByText(ru.worktreeMode);
    fillNewBranch();
    for (const mode of ['edit', 'open']) {
        fireEvent.click(button(ru.worktreeCreate));
        const error = await screen.findByText(ru.worktreeInvalidBranch);
        expect(document.activeElement).toBe(error);
        if (mode === 'edit') type(ru.worktreeBranchName, 'feature/edited');
        else fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${ru.worktreeOpen}`) }));
        expect(screen.queryByText(ru.worktreeInvalidBranch)).toBeNull();
    }
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${ru.worktreeNew}`) }));
    expect(screen.getByDisplayValue('feature/edited')).toBeTruthy();
    expect(screen.getByDisplayValue('feature-new')).toBeTruthy();
    expect(log).toHaveBeenCalledWith('worktree-prepare-failed', { key: 'worktreeInvalidBranch' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private detail');
});

it('blocks repeated actions during preparation and retries only opening after a session failure', async () => {
    const pending = Promise.withResolvers<string>();
    const prepare = vi.fn<WorktreeModalProps['prepare']>().mockReturnValue(pending.promise);
    const openSession = vi.fn<WorktreeModalProps['openSession']>()
        .mockRejectedValueOnce(new Error('private detail'))
        .mockResolvedValueOnce(undefined);
    const { onClose } = renderDialog({ prepare, openSession });
    await screen.findByRole('button', { name: ru.worktreeSourceBranch });
    fillNewBranch();
    const create = button(ru.worktreeCreate);

    fireEvent.click(create);
    fireEvent.click(create);
    expect(create).toHaveProperty('disabled', true);
    expect(button(ru.cancel)).toHaveProperty('disabled', true);
    pending.resolve('/prepared');
    await screen.findByText(ru.worktreeSessionFailed);
    expect(screen.queryByText('private detail')).toBeNull();
    fireEvent.click(button(ru.worktreeRetryOpen));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(prepare).toHaveBeenCalledOnce();
    expect(openSession.mock.calls).toStrictEqual([['/prepared'], ['/prepared']]);
});

it('cancels repository inspection when the modal unmounts', () => {
    const pending = Promise.withResolvers<WorktreeInspection>();
    const inspect = vi.fn<WorktreeModalProps['inspect']>().mockReturnValue(pending.promise);
    const { unmount } = renderDialog({ inspect });
    expect(screen.getByText(ru.loading)).toBeTruthy();
    const signal = inspect.mock.calls[0]?.[0];

    unmount();

    expect(signal?.aborted).toBe(true);
});

function renderDeletion() {
    const deletableCheckouts = [
        { path: '/linked/feature', branch: 'feature' },
        { path: '/linked/detached', branch: null }
    ];
    const onDeleted = vi.fn();
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
        Response.json({ ok: true, result: { worktreeRemoved: true, warnings: [] } })
    );
    vi.stubGlobal('fetch', fetch);
    render(
        <DeleteWorktreeModal
            target={{ workspaceId: 'project', displayTitle: 'Project', path: '/projects/repo' }}
            repository={repository({ checkouts: [{ path: '/projects/repo', branch: 'main' }, ...deletableCheckouts], deletableCheckouts })}
            t={key => ru[key]}
            onClose={vi.fn()}
            onDeleted={onDeleted}
        />
    );
    return { fetch, onDeleted };
}

it('keeps the dialog open on an ownership conflict and reports partial success separately', async () => {
    mountNotifications();
    const { fetch, onDeleted } = renderDeletion();
    fetch.mockResolvedValueOnce(Response.json({ ok: false, code: 'ownershipConflict' }, { status: 409 }))
        .mockResolvedValueOnce(Response.json({ ok: true, result: { worktreeRemoved: true, warnings: ['branchDeleteFailed', 'workspaceDeleteFailed'] } }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
        fireEvent.click(button(ru.worktreeCheckout));
        fireEvent.click(button('feature (/linked/feature)'));
        await act(async () => { fireEvent.click(button(ru.worktreeDeleteAction)); });
        const message = await screen.findByText(en.worktreeOwnershipConflict, { exact: false });
        expect(message.textContent).toBe(`${en.worktreeOwnershipConflict}\n/linked/feature`);
        expect(message.closest('aside')?.dataset.severity).toBe('error');
        expect(onDeleted).not.toHaveBeenCalled();
        fireEvent.click(button(ru.worktreeDeleteAction));
        await waitFor(() => expect(onDeleted).toHaveBeenCalledExactlyOnceWith(
            ['branchDeleteFailed', 'workspaceDeleteFailed'], { path: '/linked/feature', branch: 'feature' }
        ));
    } finally {
        error.mockRestore();
    }
});

it('keeps deletion failures for different checkouts separate and never reports raw diagnostics', async () => {
    mountNotifications();
    const { fetch, onDeleted } = renderDeletion();
    fetch.mockRejectedValue(new Error('private detail'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
        for (const label of ['feature (/linked/feature)', `${ru.worktreeDetached} (/linked/detached)`]) {
            fireEvent.click(button(ru.worktreeCheckout));
            fireEvent.click(button(label));
            await act(async () => { fireEvent.click(button(ru.worktreeDeleteAction)); });
        }
        const failure = en.worktreeDeleteFailed;
        expect(screen.getByText(failure, { exact: false }).textContent).toBe(`${failure}\n/linked/feature`);
        fireEvent.click(button('More: 1'));
        expect(screen.getByText(failure, { exact: false }).textContent).toBe(`${failure}\n/linked/detached`);
        expect(error.mock.calls).toEqual([['[workspace-manager] worktreeDeleteFailed'], ['[workspace-manager] worktreeDeleteFailed']]);
        expect(onDeleted).not.toHaveBeenCalled();
    } finally {
        error.mockRestore();
    }
});

it('blocks branch operations without folder removal and keeps the selected target locked until deletion completes', async () => {
    const { fetch, onDeleted } = renderDeletion();
    const response = Promise.withResolvers<Response>();
    fetch.mockReturnValueOnce(response.promise);
    fireEvent.click(button(ru.worktreeCheckout));
    fireEvent.click(button('feature (/linked/feature)'));
    fireEvent.click(screen.getByLabelText(ru.worktreeDeleteBranch));
    fireEvent.click(screen.getByLabelText(ru.worktreeMergeFirst));
    fireEvent.click(screen.getByLabelText(ru.worktreeDeleteFolder));
    expect(button(ru.worktreeDeleteAction)).toHaveProperty('disabled', true);
    for (const label of [ru.worktreeDeleteBranch, ru.worktreeMergeFirst]) {
        expect(screen.getByLabelText(label)).toHaveProperty('disabled', true);
        expect(screen.getByLabelText(label)).toHaveProperty('checked', false);
    }
    fireEvent.click(screen.getByLabelText(ru.worktreeDeleteFolder));
    fireEvent.click(button(ru.worktreeDeleteAction));
    for (const name of [ru.worktreeDeleteAction, ru.worktreeCheckout, ru.cancel, ru.close]) {
        expect(button(name)).toHaveProperty('disabled', true);
    }
    fireEvent.click(button(ru.worktreeDeleteAction));
    expect(fetch).toHaveBeenCalledOnce();
    await act(async () => response.resolve(Response.json({ ok: true, result: { worktreeRemoved: true, warnings: [] } })));
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith([], { path: '/linked/feature', branch: 'feature' });
});

it('requires an explicit linked checkout and submits its path and branch options under the root workspace ID', async () => {
    const { fetch, onDeleted } = renderDeletion();
    expect(button(ru.worktreeDeleteAction)).toHaveProperty('disabled', true);
    fireEvent.click(button(ru.worktreeCheckout));
    expect(screen.queryByRole('button', { name: 'main (/projects/repo)' })).toBeNull();
    fireEvent.click(button('feature (/linked/feature)'));
    fireEvent.click(screen.getByLabelText(ru.worktreeDeleteBranch));
    fireEvent.click(screen.getByLabelText(ru.worktreeMergeFirst));
    fireEvent.click(button(ru.worktreeMergeInto));
    expect(screen.queryByRole('button', { name: 'feature' })).toBeNull();
    fireEvent.click(button('busy'));
    fireEvent.click(button(ru.worktreeDeleteAction));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledExactlyOnceWith([], { path: '/linked/feature', branch: 'feature' }));
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
        workspaceId: 'project', targetToken: 'inspection', worktreePath: '/linked/feature', expectedBranch: 'feature', deleteBranch: true, mergeInto: 'busy'
    }));
});

it('resets destructive options when the target changes and submits detached HEAD without branch operations', async () => {
    const { fetch, onDeleted } = renderDeletion();
    fireEvent.click(button(ru.worktreeCheckout));
    fireEvent.click(button('feature (/linked/feature)'));
    fireEvent.click(screen.getByLabelText(ru.worktreeDeleteBranch));
    fireEvent.click(screen.getByLabelText(ru.worktreeMergeFirst));
    fireEvent.click(button(ru.worktreeCheckout));
    fireEvent.click(button(`${ru.worktreeDetached} (/linked/detached)`));
    for (const label of [ru.worktreeDeleteBranch, ru.worktreeMergeFirst]) {
        expect(screen.getByLabelText(label)).toHaveProperty('checked', false);
        expect(screen.getByLabelText(label)).toHaveProperty('disabled', true);
    }
    expect(screen.queryByLabelText(ru.worktreeMergeInto)).toBeNull();
    fireEvent.click(button(ru.worktreeDeleteAction));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledExactlyOnceWith([], { path: '/linked/detached', branch: null }));
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
        workspaceId: 'project', targetToken: 'inspection', worktreePath: '/linked/detached', expectedBranch: null, deleteBranch: false
    }));
});
