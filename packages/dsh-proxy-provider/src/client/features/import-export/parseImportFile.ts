import type { ProxyAuth, ProxyProfile, SanitizedProxyAuth } from '../../../shared/models/ProxyModels.ts';
import { sanitizeHostInput } from '../../../shared/utils/hostUtils.ts';

interface ImportProfile extends Pick<ProxyProfile, 'id' | 'name' | 'host'> {
    readonly protocol?: string;
    readonly port: number | string;
    readonly auth?: Partial<ProxyAuth & SanitizedProxyAuth>;
    readonly ignoreSslErrors?: boolean;
}

interface ImportConfig {
    readonly encryptedCredentials?: boolean;
    readonly profiles?: readonly ImportProfile[];
    readonly providerBindings?: Readonly<Record<string, string | null>>;
    readonly defaultTestUrl?: string;
}

export interface ImportedPayload extends ImportConfig {
    readonly config?: ImportConfig;
}

const invalidSettings = 'Invalid proxy settings file. Check the profiles and assignments.';

function validProfile(profile: ImportProfile): boolean {
    if (typeof profile?.id !== 'string' || !profile.id.trim() || typeof profile.name !== 'string' || !profile.name.trim()) return false;
    if (!sanitizeHostInput(profile.host) || (typeof profile.port !== 'number' && typeof profile.port !== 'string')) return false;
    const port = Number(profile.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;

    const { protocol, ignoreSslErrors, auth } = profile;
    if (protocol !== undefined && (typeof protocol !== 'string' || !['http', 'https', 'socks5'].includes(protocol.toLowerCase())))
        return false;
    if (ignoreSslErrors !== undefined && typeof ignoreSslErrors !== 'boolean') return false;
    if (auth === undefined) return true;
    if (!auth || typeof auth !== 'object' || Array.isArray(auth)) return false;
    // Host ищет сохранённые данные для входа до trim(id), а заменяет профиль уже после него.
    if (auth.enabled && profile.id !== profile.id.trim()) return false;
    if (auth.exportCipher !== undefined && (typeof auth.exportCipher !== 'string' || !auth.exportCipher.trim())) return false;
    return (
        [auth.enabled, auth.clearCredentials, auth.hasCredentials].every(value => value === undefined || typeof value === 'boolean') &&
        [auth.username, auth.password, auth.cipher, auth.usernameMask].every(value => value === undefined || typeof value === 'string')
    );
}

function validProtectedProfile({ auth }: ImportProfile): boolean {
    if (!auth) return true;
    // Пропуск на Host исключает только exportCipher, остальные поля могли бы заменить сохранённые данные.
    if (auth.username || auth.password || auth.cipher || auth.clearCredentials) return false;
    // Обычный экспорт содержит только маску. В защищённом у каждого профиля с данными должна быть и сама запись.
    return Boolean(auth.exportCipher) || (!auth.hasCredentials && !auth.usernameMask);
}

function validEntries(profiles: readonly ImportProfile[], bindings: ImportConfig['providerBindings']): boolean {
    // Host отбрасывает повторные id после trim, а неизвестную цель назначения заменяет прямым подключением.
    const ids = new Set<string>();
    for (const profile of profiles) {
        if (!validProfile(profile)) return false;
        const id = profile.id.trim();
        if (ids.has(id)) return false;
        ids.add(id);
    }
    if (bindings === undefined) return true;
    if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return false;
    return Object.entries(bindings).every(
        ([provider, id]) => provider !== '' && provider === provider.trim() && provider !== '__proto__' && (id === null || ids.has(id))
    );
}

export function parseImportFile(text: string) {
    let payload: ImportedPayload;
    try {
        payload = JSON.parse(text) as ImportedPayload;
    } catch {
        // Сообщение JSON.parse может содержать фрагмент файла с учётными данными.
        return 'Invalid JSON file for proxy settings import';
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 'Invalid import file: expected a JSON object';

    // Как и на Host, при наличии вложенной конфигурации читаем профили только из неё.
    const config = payload.config === undefined ? payload : payload.config;
    if (!config || typeof config !== 'object' || Array.isArray(config)) return invalidSettings;
    if (!Array.isArray(config.profiles)) return 'Invalid import file: "profiles" array is required';
    if (
        (payload.encryptedCredentials !== undefined && typeof payload.encryptedCredentials !== 'boolean') ||
        (config.encryptedCredentials !== undefined && typeof config.encryptedCredentials !== 'boolean') ||
        (config.defaultTestUrl !== undefined && typeof config.defaultTestUrl !== 'string') ||
        !validEntries(config.profiles, config.providerBindings)
    )
        return invalidSettings;
    const encrypted =
        payload.encryptedCredentials || config.encryptedCredentials || config.profiles.some(profile => profile.auth?.exportCipher);
    if (encrypted && !config.profiles.every(validProtectedProfile)) return invalidSettings;
    return { payload, encrypted };
}
