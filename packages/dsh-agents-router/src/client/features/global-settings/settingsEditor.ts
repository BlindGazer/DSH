import { publishNotification } from '@kalex/dsh-core';
import { createClientLogger } from '@kalex/dsh-logger-core';
import { DEFAULT_GLOBAL_SETTINGS } from '../../../shared/constants/constants.ts';
import { locales } from '../../../shared/constants/localizations/RouterUiLocalization.ts';
import type { GlobalSettings } from '../../../shared/models/RouterModels.ts';
import { globalSettingsApi, notifyGlobalSettingsSaved } from './globalSettingsApi.ts';

interface EditorState {
    readonly settings: GlobalSettings | undefined;
    readonly loadFailed: boolean;
    readonly busy: boolean;
}

const logger = createClientLogger({ sink: (level, message, context) => console[level](message, context) });
const initial: EditorState = { settings: undefined, loadFailed: false, busy: false };
export const emptyEditorState = () => initial;

// Запрос принадлежит редактору, а не странице или окну, которое сейчас его показывает.
export function createSettingsEditor() {
    let state = initial;
    let request: AbortController | undefined;
    const listeners = new Set<() => void>();

    function publish(next: EditorState) {
        state = next;
        for (const notify of listeners) notify();
    }

    async function run(draft?: GlobalSettings) {
        if (request || !listeners.size) return;
        const controller = new AbortController();
        request = controller;
        publish({ settings: draft, loadFailed: false, busy: Boolean(draft) });
        try {
            const { settings } = draft
                ? await globalSettingsApi.save(draft, controller.signal)
                : await globalSettingsApi.load(controller.signal);
            if (controller.signal.aborted) return;
            publish({ settings, busy: false, loadFailed: false });
            if (draft) {
                notifyGlobalSettingsSaved(settings);
                publishNotification({
                    source: 'Agents Router',
                    severity: 'success',
                    title: locale => locales[locale].globalSettings,
                    message: locale => locales[locale].saved
                });
            }
        } catch {
            if (controller.signal.aborted) return;
            // Не сохраняем и не показываем непроверенный текст ответа сервера.
            logger.error('Agents Router global settings request failed', {
                event: 'global_settings',
                operation: draft ? 'save' : 'load',
                errorCode: 'request_failed'
            });
            publish({ settings: draft, busy: false, loadFailed: !draft });
            publishNotification({
                source: 'Agents Router',
                severity: 'error',
                title: locale => locales[locale][draft ? 'settingsSaveFailed' : 'settingsLoadFailed'],
                message: locale => locales[locale][draft ? 'retrySave' : 'retryLoad']
            });
        } finally {
            if (request === controller) request = undefined;
        }
    }

    function subscribe(notify: () => void) {
        listeners.add(notify);
        if (state === initial)
            queueMicrotask(() => {
                if (state === initial) void run();
            });
        return () => {
            listeners.delete(notify);
            // При смене слота React сначала снимает старую подписку и затем подключает новую.
            if (!listeners.size)
                queueMicrotask(() => {
                    if (listeners.size) return;
                    request?.abort();
                    request = undefined;
                    state = initial;
                });
        };
    }

    function update<K extends keyof GlobalSettings>(key: K, value: GlobalSettings[K]) {
        if (!request && state.settings) publish({ ...state, settings: { ...state.settings, [key]: value } });
    }

    function resetDefaults() {
        if (!request && state.settings) publish({ ...state, settings: DEFAULT_GLOBAL_SETTINGS });
    }

    return {
        subscribe,
        snapshot: () => state,
        actions: {
            update,
            resetDefaults,
            reload: () => run(),
            save: () => state.settings && run(state.settings)
        }
    };
}

export type SettingsEditor = ReturnType<typeof createSettingsEditor>;
export const pageEditor = createSettingsEditor();
