// @vitest-environment jsdom
import { NotificationHost } from '@kalex/dsh-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import styles from '../src/client/features/manage-workspaces/WorkspaceManager.module.scss';
import { en, ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { mountNotifications } from './utils/tests/mocks/notifications.tsx';

const api = '../src/client/features/manage-workspaces/services/addirApi.ts';
afterEach(() => {
    cleanup();
    vi.doUnmock(api);
    vi.resetModules();
});

describe('workspace settings', () => {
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

    it('saves all global options without presenting a second editor or folder permission controls', async () => {
        const host = mountNotifications();
        vi.resetModules();
        const saveGlobalConfig = vi.fn(async () => undefined);
        vi.doMock(api, () => ({
            fetchGlobalConfig: vi.fn(async () => ({ enableTools: false, enableContextInjection: true, enforceReadOnly: true })),
            saveGlobalConfig
        }));
        const { AddirSettingsSection } = await import('../src/client/features/manage-workspaces/components/SettingsSection.tsx');
        render(<AddirSettingsSection t={key => ru[key]} />);
        const context = await screen.findByText(ru.context);
        expect(context.closest(`.${styles.setting}`)?.querySelector('button')?.getAttribute('data-checked')).toBe('true');
        expect(context.closest(`.dsh-core-root.${styles.settings}`)?.matches(`.${styles.features}`)).toBe(false);
        expect(screen.queryByRole('button', { name: /Изменить|Права доступа/ })).toBeNull();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByText(ru.readOnly)).toBeNull();
        for (const label of [ru.tools, ru.context, ru.guard]) {
            const toggle = screen.getByText(label).closest(`.${styles.setting}`)?.querySelector('button');
            if (!toggle) throw new Error(`Missing setting: ${label}`);
            fireEvent.click(toggle);
        }
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: ru.save })); });
        await waitFor(() => expect(saveGlobalConfig).toHaveBeenCalledExactlyOnceWith({ enableTools: true, enableContextInjection: false, enforceReadOnly: false }));
        expect(await screen.findByText(en.saved)).toBeTruthy();
        host.rerender(<NotificationHost locale="ru" theme="light" />);
        expect(screen.getByText(ru.saved).closest('aside')?.dataset.severity).toBe('success');
    });

    it('retries reads, locks all controls during save and preserves the draft on rejection without exposing the response', async () => {
        mountNotifications();
        const pending = Promise.withResolvers<void>();
        const fetchGlobalConfig = vi.fn(async () => ({ enableTools: true, enableContextInjection: true, enforceReadOnly: true }))
            .mockRejectedValueOnce(new Error('private detail'));
        const saveGlobalConfig = vi.fn(() => pending.promise);
        vi.doMock(api, () => ({ fetchGlobalConfig, saveGlobalConfig }));
        const { AddirSettingsSection } = await import('../src/client/features/manage-workspaces/components/SettingsSection.tsx');
        render(<AddirSettingsSection t={key => en[key]} />);
        await screen.findByText(en.featuresLoadFailed);
        expect(screen.queryByText('private detail')).toBeNull();
        fireEvent.click(screen.getByText(en.retry));
        const guard = (await screen.findByText(en.guard)).closest(`.${styles.setting}`)?.querySelector('button');
        if (!guard) throw new Error('Missing guard switch');
        fireEvent.click(guard);
        fireEvent.click(screen.getByText(en.save));
        for (const button of screen.getAllByRole('button')) expect(button).toHaveProperty('disabled', true);
        await act(async () => pending.reject(new Error('private detail')));
        expect(screen.getByText(en.featuresSaveFailed).closest('aside')?.dataset.severity).toBe('error');
        expect(screen.queryByText('private detail')).toBeNull();
        expect(guard.getAttribute('data-checked')).toBe('false');
        expect(guard.disabled).toBe(false);
        expect(fetchGlobalConfig).toHaveBeenCalledTimes(2);
    });
});
