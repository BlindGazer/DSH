// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceAddirModal } from '../src/client/features/manage-workspaces/components/WorkspaceAddirModal.tsx';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';

const target = { workspaceId: 'project', displayTitle: 'Project', path: '/projects/repo' };

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('keeps the directory editor and its draft when the slot supplies a new translator', async () => {
    const fetch = vi.fn(async () => Response.json({ directories: [] }));
    vi.stubGlobal('fetch', fetch);
    const props = { target, onClose: vi.fn(), rename: vi.fn(), removeWorkspace: vi.fn(), pick: vi.fn() };
    const { rerender } = render(<WorkspaceAddirModal {...props} t={key => en[key]} />);
    await screen.findByRole('button', { name: en.add });
    const title = screen.getByText(en.title);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Unsaved draft' } });

    rerender(<WorkspaceAddirModal {...props} t={key => ru[key]} />);

    expect(screen.getByText(ru.title)).toBe(title);
    expect(screen.getByDisplayValue('Unsaved draft')).toBe(input);
    expect(screen.getByRole('button', { name: ru.add })).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
});
