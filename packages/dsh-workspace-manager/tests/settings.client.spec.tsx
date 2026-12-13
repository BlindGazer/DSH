// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import styles from '../src/client/features/manage-workspaces/WorkspaceManager.module.scss';
import type { UseWorkspaceSnapshot, WorkspaceSelector, WorkspaceSnapshot } from '../src/client/models/WorkspaceManagerClientContext.ts';
import { ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';

const api = '../src/client/features/manage-workspaces/services/addirApi.ts';
afterEach(() => {
    cleanup();
    vi.doUnmock(api);
    vi.resetModules();
});

describe('settings editor fallback', () => {
    it('limits the full-width settings layout to the VS Code features section', async () => {
        vi.resetModules();
        vi.doMock(api, () => ({
            fetchGlobalConfig: async () => ({}),
            vscodeEnabled: { subscribe: () => () => undefined, getSnapshot: () => true }
        }));
        const { WorkspaceFeaturesSettings } = await import('../src/client/features/vscode/WorkspaceFeaturesSettings.tsx');
        render(<WorkspaceFeaturesSettings t={key => ru[key]} />);
        const label = await screen.findByText(ru.vscodeFeature);
        expect(label.closest(`.dsh-core-root.${styles.settings}.${styles.features}`)).not.toBeNull();
        expect(label.closest(`.${styles.setting}`)?.querySelector('button')?.getAttribute('data-checked')).toBe('true');
    });

    it('opens the selected workspace editor from the settings section', async () => {
        vi.resetModules();
        vi.doMock(api, () => ({
            fetchGlobalConfig: vi.fn(async () => ({ enableTools: false, enableContextInjection: true, enforceReadOnly: true })),
            saveGlobalConfig: vi.fn(async () => undefined)
        }));
        const { AddirSettingsSection } = await import('../src/client/features/manage-workspaces/components/SettingsSection.tsx');
        const snapshot: WorkspaceSnapshot = {
            items: [{ workspaceId: 'one', title: 'Project One', path: '/one', sessionIds: [], createdAt: '', updatedAt: '' }]
        };
        const useWorkspaces: UseWorkspaceSnapshot = <Selected,>(selector: WorkspaceSelector<Selected>): Selected => selector(snapshot);
        const openEdit = vi.fn();
        render(
            <AddirSettingsSection
                t={key => ru[key]}
                useWorkspaces={useWorkspaces}
                openEdit={openEdit}
            />
        );
        const context = await screen.findByText(ru.context);
        expect(context.closest(`.${styles.setting}`)?.querySelector('button')?.getAttribute('data-checked')).toBe('true');
        expect(context.closest(`.dsh-core-root.${styles.settings}`)?.matches(`.${styles.features}`)).toBe(false);
        expect(screen.getByText('Project One')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
        expect(openEdit).toHaveBeenCalledWith('one');
    });
});
