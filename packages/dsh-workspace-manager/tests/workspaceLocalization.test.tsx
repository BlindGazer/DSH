// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PermissionsModal } from '../src/client/features/manage-workspaces/components/PermissionsModal.tsx';
import { createSnapshotStore } from '../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorkspacePermissions } from '../src/shared/models/WorkspacePermissions.ts';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('updates permissions labels and warnings without reloading the selected workspace', async () => {
    const request = { workspaceId: 'project', displayTitle: 'Project', access: createSnapshotStore(true) };
    const permissions: WorkspacePermissions = {
        workspaceId: request.workspaceId, revision: 'one', enforceReadOnly: false, conflicts: [],
        folders: [{ path: '/projects/repo', primary: true, readOnly: false }, { path: '/projects/extra', primary: false, readOnly: false }]
    };
    const fetch = vi.fn(async () => Response.json({ ok: true, permissions }));
    vi.stubGlobal('fetch', fetch);
    const props = { request, onClose: vi.fn() };
    const { rerender } = render(<PermissionsModal {...props} t={key => en[key]} />);
    await screen.findByText(en.primary);
    const title = screen.getByText('Folder permissions');
    const warning = screen.getByText(en.permissionsDisabled);
    const toggle = screen.getByTestId(TestId.Common.Switch);
    fireEvent.click(toggle);

    rerender(<PermissionsModal {...props} t={key => ru[key]} />);

    expect(screen.getByText('Права доступа')).toBe(title);
    expect(screen.getByText(ru.permissionsDisabled)).toBe(warning);
    expect(screen.getByText(ru.primary)).toBeTruthy();
    expect(screen.getByText(ru.readOnly)).toBeTruthy();
    expect(screen.getByTestId(TestId.Common.Switch)).toBe(toggle);
    expect(screen.getByRole('switch', { name: `${ru.readOnly}: /projects/extra`, checked: true })).toBe(toggle);
    expect(toggle.getAttribute('data-checked')).toBe('true');
    expect(screen.getByRole('button', { name: ru.save })).toHaveProperty('disabled', false);
    expect(fetch).toHaveBeenCalledTimes(1);
});
