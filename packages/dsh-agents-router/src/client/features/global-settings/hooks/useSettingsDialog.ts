import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createSettingsEditor, pageEditor, type SettingsEditor } from '../settingsEditor.ts';
import { useGlobalSettings } from './useGlobalSettings.ts';

export const settingsTitleId = 'agents-router-settings-title';

// DSH может смонтировать конфигурацию, пока ещё открыт диалог другого слота.
// Храним только признак занятости, без черновиков и ссылок на React-деревья.
let dialogVisible = false;
const listeners = new Set<() => void>();

function setDialogVisible(visible: boolean) {
    dialogVisible = visible;
    for (const notify of listeners) notify();
}

function subscribe(notify: () => void) {
    listeners.add(notify);
    return () => listeners.delete(notify);
}

export function useSettingsPageDeferred() {
    return useSyncExternalStore(
        subscribe,
        () => dialogVisible,
        () => false
    );
}

export function useSettingsDialog() {
    const [session, setSession] = useState<SettingsEditor | null>(null);
    const open = session !== null;
    const editor = useGlobalSettings(session);

    useLayoutEffect(() => {
        if (!open) return undefined;
        setDialogVisible(true);
        return () => setDialogVisible(false);
    }, [open]);

    function show() {
        // Входы находятся в разных слотах. Уже открытая форма владеет черновиком.
        const title = document.getElementById(settingsTitleId);
        if (title && !title.closest('[hidden], [inert]') && title.checkVisibility?.() !== false) {
            title.focus({ preventScroll: true });
            if (document.activeElement === title) {
                title.scrollIntoView?.({ block: 'center' });
                return;
            }
        }
        // Скрытая страница отдаёт окну тот же редактор. Без страницы окно владеет отдельным черновиком.
        if (!dialogVisible) setSession(title ? pageEditor : createSettingsEditor());
    }

    function close() {
        if (!session?.snapshot().busy) setSession(null);
    }

    return { open, show, close, editor };
}
