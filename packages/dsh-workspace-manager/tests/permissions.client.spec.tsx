// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PermissionsModal } from '../src/client/features/manage-workspaces/components/PermissionsModal.tsx';
import { createSnapshotStore } from '../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { en } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorkspacePermissions } from '../src/shared/models/WorkspacePermissions.ts';

const main = { path: '/main', primary: true, readOnly: false };
const docs = { path: '/docs', primary: false, readOnly: true };
const src = { path: '/src', primary: false, readOnly: false };
const saved: WorkspacePermissions = {
    workspaceId: 'selected', revision: 'v1', enforceReadOnly: true, conflicts: [], folders: [main, docs, src]
};

function reply(overrides: Partial<WorkspacePermissions> = {}) {
    return Response.json({ ok: true, permissions: { ...saved, ...overrides } });
}

function setup() {
    const fetch = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>().mockImplementation(async () => reply());
    vi.stubGlobal('fetch', fetch);
    const access = createSnapshotStore(true);
    const request = { workspaceId: saved.workspaceId, displayTitle: 'Same name', access };
    const onClose = vi.fn();
    const open = () => render(<PermissionsModal request={request} t={key => en[key]} onClose={onClose} />);
    const bodies = () => fetch.mock.calls.map(([, init]) => init.body);
    return { fetch, access, onClose, open, bodies };
}

function toggle(path: string) {
    const control = screen.getByText(path).parentElement?.querySelector('button');
    if (!control) throw new Error(`Missing switch for ${path}`);
    return control;
}

function button(name: string) {
    return screen.getByRole('button', { name });
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('folder permission changes', () => {
    it('saves only the complete set of additional paths and flags, then reads the stored values on a fresh mount', async () => {
        const { open, fetch, bodies, onClose } = setup();
        const view = open();
        await screen.findByText(src.path);
        expect(button(en.save)).toHaveProperty('disabled', true);
        expect(screen.getAllByTestId(TestId.Common.Switch)).toHaveLength(2);
        expect(screen.getByRole('switch', { name: 'Read only: /docs', checked: true })).toBe(toggle(docs.path));
        expect(screen.getByRole('switch', { name: 'Read only: /src', checked: false })).toBe(toggle(src.path));
        fireEvent.click(toggle(src.path));
        expect(screen.getByRole('switch', { name: 'Read only: /src', checked: true })).toBe(toggle(src.path));
        fireEvent.click(toggle(src.path));
        expect(button(en.save)).toHaveProperty('disabled', true);
        fireEvent.click(toggle(src.path));
        expect(fetch).toHaveBeenCalledOnce();
        const updated = { revision: 'v2', folders: [main, { ...src, readOnly: true }, docs] };
        fetch.mockResolvedValueOnce(reply(updated)).mockResolvedValueOnce(reply(updated));
        fireEvent.click(button(en.save));
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
        expect(bodies()).toEqual([
            JSON.stringify({ workspaceId: 'selected' }),
            JSON.stringify({ workspaceId: 'selected', revision: 'v1', folders: [{ path: '/docs', readOnly: true }, { path: '/src', readOnly: true }] })
        ]);
        view.unmount();
        open();
        await screen.findByText(src.path);
        expect(toggle(src.path).getAttribute('data-checked')).toBe('true');
        expect(button(en.save)).toHaveProperty('disabled', true);
        expect(bodies()[2]).toBe(JSON.stringify({ workspaceId: 'selected' }));
    });

    it('leaves saved flags unchanged on cancel, including when protection is disabled', async () => {
        const { open, fetch, onClose } = setup();
        fetch.mockResolvedValueOnce(reply({ enforceReadOnly: false }));
        const view = open();
        await screen.findByText(en.permissionsDisabled);
        fireEvent.click(toggle(docs.path));
        expect(toggle(docs.path).getAttribute('data-checked')).toBe('false');
        fireEvent.click(button(en.cancel));
        expect(onClose).toHaveBeenCalledOnce();
        expect(fetch).toHaveBeenCalledOnce();
        view.unmount();
        open();
        await screen.findByText(docs.path);
        expect(toggle(docs.path).getAttribute('data-checked')).toBe('true');
    });

    it('shows a protected main folder without a switch even when no other folders remain', async () => {
        const { fetch, open } = setup();
        fetch.mockResolvedValueOnce(reply({ folders: [{ ...docs, primary: true }] }));
        open();
        await screen.findByText(en.permissionsSingle);
        expect(screen.getByText(docs.path).parentElement?.textContent).toContain(en.primary);
        expect(screen.getByText(en.readOnly)).toBeTruthy();
        expect(screen.queryByTestId(TestId.Common.Switch)).toBeNull();
        expect(button(en.save)).toHaveProperty('disabled', true);
        fireEvent.click(button(en.save));
        expect(fetch).toHaveBeenCalledOnce();
    });

    it.each([200, 403, 409, 500])('preserves an unconfirmed draft on HTTP %s until explicit reload and does not move it onto new paths', async status => {
        const { open, fetch, onClose, bodies } = setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const next = { revision: 'v2', folders: [{ ...docs, primary: true }, { ...main, primary: false }, { ...src, path: '/added' }] };
        const rejection = status === 200 ? reply() : Response.json({ ok: false, error: 'private' }, { status });
        fetch.mockResolvedValueOnce(reply()).mockResolvedValueOnce(rejection).mockResolvedValueOnce(reply(next));
        open();
        await screen.findByText(src.path);
        fireEvent.click(toggle(src.path));
        fireEvent.click(button(en.save));
        await screen.findByText(en.permissionsSaveFailed);
        expect(onClose).not.toHaveBeenCalled();
        expect(toggle(src.path).getAttribute('data-checked')).toBe('true');
        expect(toggle(src.path)).toHaveProperty('disabled', true);
        expect(screen.queryByText('private')).toBeNull();
        expect(fetch).toHaveBeenCalledTimes(2);
        fireEvent.click(button(en.permissionsReload));
        await screen.findByText('/added');
        expect(bodies()[2]).toBe(JSON.stringify({ workspaceId: 'selected' }));
        expect(screen.queryByText(src.path)).toBeNull();
        expect(toggle('/added').getAttribute('data-checked')).toBe('false');
        expect(screen.getByText(docs.path).parentElement?.textContent).toContain(en.primary);
        expect(toggle(main.path).getAttribute('data-checked')).toBe('false');
        expect(button(en.save)).toHaveProperty('disabled', true);
    });

    it('does not submit twice, close mid-save or accept a late reply after revocation', async () => {
        const { open, access, fetch, onClose } = setup();
        const pending = Promise.withResolvers<Response>();
        fetch.mockResolvedValueOnce(reply()).mockReturnValueOnce(pending.promise);
        const view = open();
        await screen.findByText(docs.path);
        fireEvent.click(toggle(docs.path));
        fireEvent.click(button(en.save));
        fireEvent.click(button(en.save));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(button(en.cancel)).toHaveProperty('disabled', true);
        expect(onClose).not.toHaveBeenCalled();
        expect(fetch).toHaveBeenCalledTimes(2);
        act(() => access.set(false));
        expect(screen.queryByText(docs.path)).toBeNull();
        expect(onClose).toHaveBeenCalledOnce();
        expect(fetch.mock.calls[1]?.[1].signal?.aborted).toBe(true);
        view.unmount();
        await act(async () => pending.resolve(reply()));
        expect(onClose).toHaveBeenCalledOnce();
    });
});

describe('legacy folder ownership', () => {
    it('requires an explicit selection and sends confirmation separately from folder changes', async () => {
        const { fetch, open, bodies, onClose } = setup();
        fetch.mockResolvedValueOnce(reply({ conflicts: [main.path] })).mockResolvedValueOnce(reply({ revision: 'confirmed' }))
            .mockResolvedValueOnce(reply({ revision: 'saved', folders: [main, { ...docs, readOnly: false }, src] }));
        open();
        const choice = await screen.findByRole('radio');
        expect(choice.closest('fieldset')?.dataset.layout).toBeUndefined();
        expect(choice).toHaveProperty('checked', false);
        expect(screen.getByText(saved.workspaceId)).toBeTruthy();
        expect(button(en.permissionsConfirm)).toHaveProperty('disabled', true);
        expect(toggle(src.path)).toHaveProperty('disabled', true);
        fireEvent.click(choice);
        expect(fetch).toHaveBeenCalledOnce();
        button(en.permissionsConfirm).focus();
        fireEvent.click(button(en.permissionsConfirm));
        await screen.findByRole('button', { name: en.save });
        expect(document.activeElement).toBe(screen.getByRole('dialog', { name: en.permissions }));
        expect(bodies()[1]).toBe(JSON.stringify({ workspaceId: 'selected', revision: 'v1', confirmRoot: main.path }));
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.queryByRole('radio')).toBeNull();
        expect(button(en.save)).toHaveProperty('disabled', true);
        fireEvent.click(toggle(docs.path));
        fireEvent.click(button(en.save));
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
        expect(bodies()[2]).toBe(JSON.stringify({ workspaceId: 'selected', revision: 'confirmed', folders: [{ path: '/docs', readOnly: false }, { path: '/src', readOnly: false }] }));
    });

    it('does not confirm ownership when the user only chooses a path and cancels', async () => {
        const { fetch, open, onClose } = setup();
        fetch.mockResolvedValueOnce(reply({ conflicts: [main.path] }));
        open();
        fireEvent.click(await screen.findByRole('radio'));
        fireEvent.click(button(en.cancel));
        expect(onClose).toHaveBeenCalledOnce();
        expect(fetch).toHaveBeenCalledOnce();
    });
});
