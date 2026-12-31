import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createSettingsEditor, pageEditor, type SettingsEditor } from '../settingsEditor.ts';
import { useGlobalSettings } from './useGlobalSettings.ts';
import { focusSettings, settingsFormId } from './useSettingsFocus.ts';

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

interface DialogSession {
    readonly editor: SettingsEditor;
    readonly savedAtOpen: symbol | undefined;
}

export function useSettingsDialog() {
    const [session, setSession] = useState<DialogSession | null>(null);
    const open = session !== null;
    const editor = useGlobalSettings(session?.editor ?? null);

    // Учитываем и запись, начатую на скрытой странице, но не её прошлый успех при повторном открытии.
    if (editor?.saved && editor.saved !== session?.savedAtOpen) setSession(null);

    useLayoutEffect(() => {
        if (!open) return undefined;
        setDialogVisible(true);
        return () => setDialogVisible(false);
    }, [open]);

    function show() {
        // Входы находятся в разных слотах. Уже открытая форма владеет черновиком.
        const form = document.getElementById(settingsFormId);
        if (form && focusSettings(form)) return;
        // Скрытая страница отдаёт окну тот же редактор. Без страницы окно владеет отдельным черновиком.
        if (dialogVisible) return;
        const target = form ? pageEditor : createSettingsEditor();
        setSession({ editor: target, savedAtOpen: target.snapshot().saved });
    }

    function close() {
        if (!session?.editor.snapshot().busy) setSession(null);
    }

    return { open, show, close, editor };
}
