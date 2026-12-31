import { DEFAULT_GLOBAL_SETTINGS } from '../../../shared/constants/constants.ts';
import type { GlobalSettings } from '../../../shared/models/RouterModels.ts';
import { validateGlobalSettings } from '../../../shared/utils/validation.ts';
import { request } from '../../utils/api.ts';

interface GlobalSettingsResponse {
    settings: GlobalSettings;
}

export interface GlobalSettingsApi {
    load(signal: AbortSignal): Promise<GlobalSettingsResponse>;
    save(settings: GlobalSettings, signal: AbortSignal): Promise<GlobalSettingsResponse>;
}

export function readGlobalSettings(settings: object | null | undefined): GlobalSettings | undefined {
    // В отличие от файла, ответ обязан быть полным: подстановка globalLogging=false может привести к удалению журналов.
    const complete = settings && Object.keys(DEFAULT_GLOBAL_SETTINGS).every(key => Object.hasOwn(settings, key));
    const checked = complete ? validateGlobalSettings(settings) : undefined;
    return checked?.valid ? checked.settings : undefined;
}

export function createGlobalSettingsApi(send: typeof request = request): GlobalSettingsApi {
    async function exchange(options: RequestInit): Promise<GlobalSettingsResponse> {
        const reply = await send<{ ok?: boolean; settings?: object | null } | null>('/global-settings', options);
        const settings = readGlobalSettings(reply?.settings);
        if (!settings || (reply?.ok !== undefined && reply.ok !== true)) throw new Error('Invalid global settings response');
        return { settings };
    }

    return {
        load: signal => exchange({ headers: { accept: 'application/json' }, signal }),
        save: (settings, signal) =>
            exchange({
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                body: JSON.stringify({ settings }),
                signal
            })
    };
}

export const globalSettingsApi = createGlobalSettingsApi();

// Открытые панели должны узнать о записи из любого слота без второго опроса /state.
const savedListeners = new Set<(settings: GlobalSettings) => void>();

export function onGlobalSettingsSaved(listener: (settings: GlobalSettings) => void) {
    savedListeners.add(listener);
    return () => {
        savedListeners.delete(listener);
    };
}

export function notifyGlobalSettingsSaved(settings: GlobalSettings) {
    for (const listener of savedListeners) listener(settings);
}
