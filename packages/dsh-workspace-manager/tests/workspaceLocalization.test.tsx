// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
        folders: [{ path: '/projects/repo', primary: true, readOnly: false }]
    };
    const fetch = vi.fn(async () => Response.json({ ok: true, permissions }));
    vi.stubGlobal('fetch', fetch);
    const props = { request, onClose: vi.fn() };
    const { rerender } = render(<PermissionsModal {...props} t={key => en[key]} />);
    await screen.findByText(en.primary);
    const title = screen.getByText('Access permissions');
    const warning = screen.getByText(en.permissionsDisabled);

    rerender(<PermissionsModal {...props} t={key => ru[key]} />);

    expect(screen.getByText('Права доступа')).toBe(title);
    expect(screen.getByText(ru.permissionsDisabled)).toBe(warning);
    expect(screen.getByText(ru.primary)).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
});
