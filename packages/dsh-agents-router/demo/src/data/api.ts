import { DEFAULT_GLOBAL_SETTINGS, DEFAULT_PROJECT_SETTINGS } from '../../../src/shared/constants/constants.ts';
import type { DiagnosisData, GlobalSettings, ProjectSettings } from '../../../src/shared/models/RouterModels.ts';
import { validateGlobalSettings, validateProjectSettings } from '../../../src/shared/utils/validation.ts';
import { example, params } from '../options.ts';
import { demoState, initialAudit, initialPath, rulesFor } from './fixtures.ts';

// Один экземпляр демо живет до перезагрузки страницы, без хранилища и доступа к DSH.
const paths = new Set(example === 'empty' ? [] : [initialPath]);
let projectScenario = params.get('project');
let stateFault = params.get('state');
let slowRetry = params.get('retry') === 'slow';
let busyWorkset = params.get('workset') === 'busy';
let busyReset = busyWorkset;
let submitted = false;
const auditFault = params.get('audit');
let slowAudit = auditFault === 'both-errors' || auditFault === 'slow' || auditFault === 'slow-empty';
let failAuditRead = auditFault === 'both-errors' || auditFault === 'read-error';
let failAuditDelete = auditFault === 'both-errors' || auditFault === 'delete-error';
let lostReactivation = params.get('retry') === 'lost-ack';
let settings: ProjectSettings = {
    ...DEFAULT_PROJECT_SETTINGS,
    projectLogging: projectScenario !== 'external' && projectScenario !== 'late-ack' && projectScenario !== 'partial-ack'
};
const incomplete = example === 'incomplete';
let globalSettings: GlobalSettings = { ...DEFAULT_GLOBAL_SETTINGS, globalLogging: example === 'logging' || incomplete };
let failLoad = example === 'load-error' || example === 'error' || incomplete;
let failSave = example === 'save-error' || incomplete;
let audit = globalSettings.globalLogging && auditFault !== 'slow-empty' ? initialAudit : '';
const fileListeners = new Set<(path: string) => void>();

export function onDemoFileOpen(listener: (path: string) => void) {
    fileListeners.add(listener);
    return () => {
        fileListeners.delete(listener);
    };
}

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
        case 'GET /state': {
            if (stateFault === 'inactive') throw new Error('session is not active in this DSH process');
            const snapshot = demoState(sessionId, [...paths], settings, globalSettings);
            if (stateFault === 'initial' || (submitted && (stateFault === 'logging' || stateFault === 'categories'))) {
                const missing = stateFault === 'categories' ? 'logCategories' : 'projectLogging';
                stateFault = null;
                const { [missing]: _omitted, ...partial } = settings;
                return { ...snapshot, settings: partial };
            }
            return snapshot;
        }
        case 'POST /reinitialize':
            stateFault = null;
            return demoState(sessionId, [...paths], settings, globalSettings);
        case 'GET /audit':
            if (failAuditRead) {
                failAuditRead = false;
                throw new Error('HTTP 503');
            }
            return { text: audit };
        case 'POST /audit/delete':
            if (failAuditDelete) {
                failAuditDelete = false;
                throw new Error('HTTP 503');
            }
            audit = '';
            break;
        case 'POST /settings': {
            submitted = true;
            const failure = projectScenario;
            projectScenario = null;
            if (failure === 'incomplete') return { ok: true, settings: {} };
            if (failure === 'slow-error') throw new Error('HTTP 503');
            const result = validateProjectSettings(input);
            if (!result.valid) throw new Error(result.errors.join('; '));
            settings = result.settings;
            return { settings };
        }
        case 'POST /reset':
            if (busyReset) {
                busyReset = false;
                throw new Error('workset can only be reset while the session is truly idle');
            }
            paths.clear();
            break;
        case 'POST /refresh':
            if (projectScenario === 'external') {
                projectScenario = null;
                // Другая сессия того же проекта записала настройки перед обновлением панели.
                settings = {
                    ...settings,
                    instructionsRoot: 'shared',
                    projectLogging: true,
                    tokenBudget: 21000,
                    redirectRootInstructionFiles: true,
                    rootInstructionFileNames: ['TEAM.md'],
                    logCategories: { ...settings.logCategories, events: false }
                };
            }
            break;
        case 'POST /diagnose':
        case 'POST /open-file':
        case 'POST /workset': {
            const path = typeof target === 'string' ? target.trim() : '';
            if (!path) throw new Error('path is required');
            if (endpoint === '/open-file') {
                // Вместо запуска редактора показываем только путь из синтетического каталога.
                const rule = rulesFor([...paths]).find(item => item.filePath === path);
                if (!rule || params.get('file') === 'missing') throw new Error('rule file is not available in this session');
                if (params.get('file') === 'unavailable') throw new Error('workspace file opening is unavailable');
                for (const show of fileListeners) show(rule.filePath);
                return { ok: true, filePath: rule.filePath };
            }
            if (endpoint === '/diagnose') {
                const rules = rulesFor([path]).map(({ source, selected, reason }) => ({ source, applies: selected, reason }));
                return { results: [{ path, rules }] } satisfies DiagnosisData;
            }
            if (busyWorkset) {
                busyWorkset = false;
                throw new Error('workset can only be changed from the UI while the session is truly idle');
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
    const scenario = route === '/settings' && options.method === 'POST' ? projectScenario : null;
    const retry = route.startsWith('/state?') && slowRetry && stateFault === null;
    if (retry) slowRetry = false;
    const delayedAudit = route.startsWith('/audit?') && slowAudit;
    if (delayedAudit) slowAudit = false;
    if (
        (route === '/global-settings' && delayed) ||
        scenario === 'slow-error' ||
        delayedAudit ||
        retry ||
        (route === '/open-file' && params.get('file') === 'slow')
    ) {
        await new Promise<void>(resolve => setTimeout(resolve, 2000));
        signal?.throwIfAborted();
    }
    if (scenario === 'late-write') {
        // Чужая версия доступна для чтения до выполнения нашей записи.
        settings = { ...settings, projectLogging: false, tokenBudget: 21000 };
        await new Promise<void>(resolve => setTimeout(resolve, 5000));
        signal?.throwIfAborted();
    }
    const result = structuredClone(respond(route, options)) as T;
    if (route === '/reinitialize' && lostReactivation) {
        lostReactivation = false;
        await new Promise<void>(resolve => setTimeout(resolve, 2000));
        signal?.throwIfAborted();
        throw new Error('HTTP 503');
    }
    if (scenario === 'late-ack' || scenario === 'lost-ack' || scenario === 'partial-ack') {
        // Запись уже видна, но сервер ещё не вернул подтверждение.
        await new Promise<void>(resolve => setTimeout(resolve, 5000));
        signal?.throwIfAborted();
        if (scenario !== 'late-ack') {
            // Другая сессия успела поменять независимые поля до сверки.
            settings = { ...settings, tokenBudget: 21000, logCategories: { ...settings.logCategories, events: false } };
            if (scenario === 'lost-ack') throw new Error('HTTP 500');
            return { ok: true, settings: {} } as T;
        }
    }
    return result;
}
