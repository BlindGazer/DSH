import { DEFAULT_GLOBAL_SETTINGS, DEFAULT_PROJECT_SETTINGS } from '../../../src/shared/constants/constants.ts';
import type { DiagnosisData, GlobalSettings, ProjectSettings } from '../../../src/shared/models/RouterModels.ts';
import { validateGlobalSettings, validateProjectSettings } from '../../../src/shared/utils/validation.ts';
import { example } from '../options.ts';
import { demoState, initialAudit, initialPath, rulesFor } from './fixtures.ts';

// Один экземпляр демо живет до перезагрузки страницы, без хранилища и доступа к DSH.
const paths = new Set(example === 'empty' ? [] : [initialPath]);
let settings: ProjectSettings = { ...DEFAULT_PROJECT_SETTINGS, projectLogging: true };
const incomplete = example === 'incomplete';
let globalSettings: GlobalSettings = { ...DEFAULT_GLOBAL_SETTINGS, globalLogging: example === 'logging' || incomplete };
let failLoad = example === 'load-error' || example === 'error' || incomplete;
let failSave = example === 'save-error' || incomplete;
let audit = globalSettings.globalLogging ? initialAudit : '';

function respond(route: string, options: RequestInit): object {
    const [endpoint, query] = route.split('?');
    const method = options.method ?? 'GET';
    const body: Record<string, string | object> = typeof options.body === 'string' ? JSON.parse(options.body) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid demo request');
    const { sessionId: id, settings: input, path: target, action } = body;
    if (method === 'POST' && (endpoint === '/global-settings' || endpoint === '/settings') && !input) {
        throw new Error('settings are required');
    }
    if (endpoint === '/global-settings') {
        if (method === 'POST') {
            if (failSave) {
                failSave = false;
                if (incomplete) return { ok: true };
                throw new Error('HTTP 503');
            }
            const result = validateGlobalSettings(input);
            if (!result.valid) throw new Error(result.errors.join('; '));
            globalSettings = result.settings;
            if (!globalSettings.globalLogging) audit = '';
        } else if (method !== 'GET') throw new Error('Unsupported demo method');
        else if (failLoad) {
            failLoad = false;
            if (incomplete) return { settings: { theme: globalSettings.theme, pollingIntervalMs: globalSettings.pollingIntervalMs } };
            throw new Error('HTTP 503');
        }
        return { settings: globalSettings };
    }
    const sessionId = method === 'GET' ? new URLSearchParams(query).get('sessionId') : id;
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('sessionId is required');

    switch (`${method} ${endpoint}`) {
        case 'GET /state':
        case 'POST /reinitialize':
            return demoState(sessionId, [...paths], settings, globalSettings);
        case 'GET /audit':
            return { text: audit };
        case 'POST /audit/delete':
            audit = '';
            break;
        case 'POST /settings': {
            const result = validateProjectSettings(input);
            if (!result.valid) throw new Error(result.errors.join('; '));
            settings = result.settings;
            return { settings };
        }
        case 'POST /reset':
            paths.clear();
            break;
        case 'POST /refresh':
            break;
        case 'POST /diagnose':
        case 'POST /open-file':
        case 'POST /workset': {
            const path = typeof target === 'string' ? target.trim() : '';
            if (!path) throw new Error('path is required');
            if (endpoint === '/open-file') break;
            if (endpoint === '/diagnose') {
                const rules = rulesFor([path]).map(({ source, selected, reason }) => ({ source, applies: selected, reason }));
                return { results: [{ path, rules }] } satisfies DiagnosisData;
            }
            if (action === 'add') paths.add(path);
            else if (action === 'release') paths.delete(path);
            else throw new Error('Invalid workset action');
            break;
        }
        default:
            throw new Error(`Unsupported demo route: ${method} ${endpoint}`);
    }
    return { ok: true };
}

export async function request<T = Record<string, string | number | boolean>>(route: string, options: RequestInit = {}): Promise<T> {
    const signal = options.signal;
    signal?.throwIfAborted();
    if (route.startsWith('/state?') && example === 'error') throw new Error('HTTP 503');
    if ((route.startsWith('/state?') || route === '/global-settings') && example === 'loading') {
        return new Promise<T>((_, reject) => {
            signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
        });
    }
    const delayed = options.method === 'POST' ? example === 'saving' : example === 'slow-load';
    if (route === '/global-settings' && delayed) {
        await new Promise<void>(resolve => setTimeout(resolve, 2000));
        signal?.throwIfAborted();
    }
    return structuredClone(respond(route, options)) as T;
}
