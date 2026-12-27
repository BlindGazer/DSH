// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { PermissionsModal } from '../src/client/features/manage-workspaces/components/PermissionsModal.tsx';
import { createSnapshotStore } from '../src/client/features/manage-workspaces/services/snapshotStore.ts';
import styles from '../src/client/features/manage-workspaces/WorkspaceManager.module.scss';
import { ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorkspacePermissions } from '../src/shared/models/WorkspacePermissions.ts';

const permissions: WorkspacePermissions = {
    workspaceId: 'project', revision: 'first', enforceReadOnly: true, conflicts: [],
    folders: [
        { path: '/projects/main', primary: true, readOnly: false },
        { path: '/projects/shared', primary: false, readOnly: true }
    ]
};

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
});

function setup() {
    const fetch = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>().mockImplementation(async () => Response.json({ ok: true, permissions }));
    vi.stubGlobal('fetch', fetch);
    const access = createSnapshotStore(true);
    const request = { workspaceId: 'project', displayTitle: 'Project', access };
    const onClose = vi.fn();
    const open = () => render(<PermissionsModal request={request} t={key => ru[key]} onClose={onClose} />);
    return { fetch, access, onClose, open };
}

describe('workspace permissions', () => {
    it.each(['light', 'dark'])('reads saved folders by id under the shell base path in the %s theme, without editing the workspace', async theme => {
        const base = document.createElement('base');
        base.href = '/nested/dsh/';
        document.head.append(base);
        onTestFinished(() => base.remove());
        document.documentElement.dataset.theme = theme;
        const { fetch, open, onClose } = setup();
        open();
        await screen.findByText('/projects/shared');
        expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL('/nested/dsh/api/dsh-workspace-manager/permissions', location.origin), expect.objectContaining({
            method: 'POST', body: JSON.stringify({ workspaceId: 'project' })
        }));
        const dialog = screen.getByTestId(TestId.Common.ModalCard);
        expect(screen.getByRole('dialog', { name: ru.permissions })).toBe(dialog);
        expect(document.activeElement).toBe(dialog);
        expect(screen.queryByText(ru.close)).toBeNull();
        fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
        expect(document.activeElement).toBe(screen.getByRole('button', { name: ru.cancel }));
        fireEvent.keyDown(document, { key: 'Tab' });
        expect(document.activeElement).toBe(screen.getByRole('button', { name: ru.close }));
        expect(dialog.matches(`.${styles.modal}`)).toBe(true);
        expect(dialog.closest(`.dsh-core-root.${styles.root}`)?.getAttribute('data-theme')).toBe(theme);
        expect(screen.getByText('/projects/main').parentElement?.textContent).toContain(ru.primary);
        expect(screen.getByText('/projects/shared').parentElement?.textContent).toContain(ru.readOnly);
        const toggle = screen.getByTestId(TestId.Common.Switch);
        expect(toggle.getAttribute('data-checked')).toBe('true');
        fireEvent.click(toggle);
        expect(toggle.getAttribute('data-checked')).toBe('false');
        expect(screen.getByRole('button', { name: ru.save })).toHaveProperty('disabled', false);
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByRole('button', { name: /Добавить|Удалить|Изменить/ })).toBeNull();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledOnce();
        expect(fetch).toHaveBeenCalledOnce();
    });

    it.each([
        { ok: false, error: 'Internal details' },
        { ok: true, permissions: { ...permissions, workspaceId: 'other' } },
        { ok: true, permissions: { ...permissions, folders: [] } },
        { ok: true, permissions: { ...permissions, folders: [...permissions.folders, permissions.folders[1]] } }
    ])('rejects failed or inconsistent replies and retries without exposing paths or details ($#)', async reply => {
        const { fetch, open } = setup();
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        fetch.mockResolvedValueOnce(Response.json(reply));
        open();
        await screen.findByText(ru.permissionsLoadFailed);
        expect(screen.queryByText('/projects/shared')).toBeNull();
        expect(screen.queryByText('Internal details')).toBeNull();
        expect(screen.queryByRole('button', { name: ru.save })).toBeNull();
        expect(log).toHaveBeenCalledOnce();
        fireEvent.click(screen.getByRole('button', { name: ru.retry }));
        await screen.findByText('/projects/shared');
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('withdraws a pending request when workspace access is revoked', async () => {
        const { fetch, open, access, onClose } = setup();
        const delayed = Promise.withResolvers<Response>();
        fetch.mockReturnValueOnce(delayed.promise);
        open();
        expect(screen.getByTestId(TestId.Common.Loading)).toBeTruthy();
        act(() => access.set(false));
        expect(onClose).toHaveBeenCalledOnce();
        expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
        await act(async () => delayed.resolve(Response.json({ ok: true, permissions })));
        expect(screen.queryByTestId(TestId.Common.ModalCard)).toBeNull();
    });
});
