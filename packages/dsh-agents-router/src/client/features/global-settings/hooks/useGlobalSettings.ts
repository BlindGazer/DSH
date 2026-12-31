import { useSyncExternalStore } from 'react';
import { emptyEditorState, type SettingsEditor } from '../settingsEditor.ts';

function inactive() {
    return () => {};
}

export function useGlobalSettings(editor: SettingsEditor | null) {
    const state = useSyncExternalStore(editor?.subscribe ?? inactive, editor?.snapshot ?? emptyEditorState, emptyEditorState);
    return editor ? { ...state, ...editor.actions } : null;
}
