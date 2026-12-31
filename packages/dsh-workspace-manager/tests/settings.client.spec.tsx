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
        mountNotifications();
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
        expect(screen.queryByRole('complementary')).toBeNull();
        expect(screen.queryByText(ru.globalTitle)).toBeNull();
    });

    it('retries reads, locks all controls during save and preserves the draft on rejection without exposing the response', async () => {
        const host = mountNotifications();
        const pending = Promise.withResolvers<void>();
        const fetchGlobalConfig = vi.fn(async () => ({ enableTools: true, enableContextInjection: true, enforceReadOnly: true }))
            .mockRejectedValueOnce(new Error('private detail'));
        const saveGlobalConfig = vi.fn(() => pending.promise);
        vi.doMock(api, () => ({ fetchGlobalConfig, saveGlobalConfig }));
        const { AddirSettingsSection } = await import('../src/client/features/manage-workspaces/components/SettingsSection.tsx');
        render(<AddirSettingsSection t={key => en[key]} />);
        await screen.findByText(en.globalLoadFailed);
        expect(screen.queryByText('private detail')).toBeNull();
        const retry = screen.getByText(en.retry);
        retry.focus();
        fireEvent.click(retry);
        const guard = (await screen.findByText(en.guard)).closest(`.${styles.setting}`)?.querySelector('button');
        if (!guard) throw new Error('Missing guard switch');
        expect(document.activeElement).toBe(screen.getByRole('switch', { name: en.tools }));
        fireEvent.click(guard);
        const save = screen.getByRole('button', { name: en.save });
        save.focus();
        fireEvent.click(save);
        save.blur();
        expect(save).toHaveProperty('disabled', true);
        for (const name of [en.tools, en.context, en.guard]) expect(screen.getByRole('switch', { name })).toHaveProperty('disabled', true);
        await act(async () => pending.reject(new Error('private detail')));
        expect(document.activeElement).toBe(save);
        expect(screen.getByText(en.globalSaveFailed).closest('aside')?.dataset.severity).toBe('error');
        expect(screen.queryByText(en.featuresSaveFailed)).toBeNull();
        host.rerender(<NotificationHost locale="ru" theme="light" />);
        expect(screen.getByRole('alert').textContent).toBe(ru.globalSaveFailed);
        expect(screen.queryByText('private detail')).toBeNull();
        expect(guard.getAttribute('data-checked')).toBe('false');
        expect(guard.disabled).toBe(false);
        expect(fetchGlobalConfig).toHaveBeenCalledTimes(2);
        // Очередь документа переживает размонтирование. Один отказ должен закрываться одним нажатием.
        fireEvent.click(screen.getByRole('button', { name: 'Закрыть уведомление' }));
        expect(screen.queryByRole('complementary')).toBeNull();
    });
});
