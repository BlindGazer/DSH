import { afterEach, expect, test, vi } from 'vitest';
import { reportProjectFailure } from '../src/client/app/routerLogger.ts';
import { globalSettingsApi } from '../src/client/features/global-settings/globalSettingsApi.ts';
import { routerApi } from '../src/client/features/router/services/routerApi.ts';
import type { GlobalSettings, RouterStateResponse } from '../src/shared/models/RouterModels.ts';

const globalSettings: GlobalSettings = {
    theme: 'dark',
    pollingIntervalMs: 3000,
    globalLogging: false
};

const routerState: RouterStateResponse = {
    sessionId: 'session-1',
    rules: [],
    skills: [],
    settings: {
        instructionsRoot: 'instructions',
        rulesFolder: 'rules',
        skillsFolder: 'skills',
        mainFile: 'AGENTS.md',
        tokenBudget: 12000,
        projectLogging: false,
        redirectRootInstructionFiles: true,
        rootInstructionFileNames: ['AGENTS.md'],
        redirectInstructionDirectories: true,
        instructionDirectoryNames: ['agents'],
        logCategories: { events: true, preflight: true, rulesDiff: true, workset: true }
    },
    globalSettings,
    metrics: { estimatedTokens: 1000, tokenBudget: 12000, lastUpdated: 0 },
    diagnostics: [],
    areas: [],
    coverage: []
};

function jsonResponse(body: object, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test.each([
    ['open-file', 404, 'rule file is not available in this session', 'ruleFileMissing'],
    ['open-file', 503, 'workspace file opening is unavailable', 'fileOpeningUnavailable'],
    ['workset', 409, 'workset can only be changed from the UI while the session is truly idle', 'worksetBusy'],
    ['reset', 409, 'workset can only be reset while the session is truly idle', 'resetBusy'],
    ['open-file', 404, 'rule file is not available in this session: private-path', 'routerRequestFailed'],
    ['open-file', 500, 'HTTP 404 private-path', 'routerRequestFailed']
] as const)('maps the exact JSON refusal for %s (%i, %s) without disclosing response data', async (route, status, error, expected) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ error }, status)));
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
    const operation = route === 'open-file' ? 'open_file' : 'project_action';
    const result = await routerApi
        .post('session-1', route)
        .catch(cause => reportProjectFailure(operation, cause instanceof Error ? cause : undefined));
    expect(result).toBe(expected);
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith('Agents Router project operation failed', {
        event: 'router_project',
        operation,
        errorCode: 'request_failed'
    });
});

test('retries state loading after a request error', async () => {
    const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse({ error: 'temporary failure' }, 503))
        .mockResolvedValueOnce(jsonResponse(routerState));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;

    await expect(routerApi.loadState('session-1', signal)).rejects.toThrow('temporary failure');
    await expect(routerApi.loadState('session-1', signal)).resolves.toEqual(routerState);

    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test.each([401, 403, 404])('reports a non-JSON Connection error as HTTP %i', async status => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('unavailable', { status })));
    await expect(routerApi.loadState('session-1', new AbortController().signal)).rejects.toThrow(`HTTP ${status}`);
});

test('passes cancellation through to the state request', async () => {
    const fetchMock = vi.fn<typeof fetch>(
        (_input, init) =>
            new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => reject(new DOMException('Request aborted', 'AbortError')), { once: true });
            })
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = routerApi.loadState('session-1', controller.signal);

    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test.each([
    {},
    { ok: true },
    { settings: null },
    { ok: false, settings: globalSettings },
    { settings: { theme: 'auto', pollingIntervalMs: 5000 } },
    { settings: { theme: 'dark', globalLogging: true } },
    { settings: { pollingIntervalMs: 3000, globalLogging: false } },
    { settings: { ...globalSettings, pollingIntervalMs: 4000 } },
    { settings: { ...globalSettings, theme: 'invalid' } },
    { settings: { ...globalSettings, globalLogging: 'true' } }
])('rejects malformed global settings on both load and save: %j', async reply => {
    vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>(async () => jsonResponse(reply))
    );
    const signal = new AbortController().signal;
    await expect(globalSettingsApi.load(signal)).rejects.toThrow('Invalid global settings response');
    await expect(globalSettingsApi.save(globalSettings, signal)).rejects.toThrow('Invalid global settings response');
});

test('saves and returns the global settings response', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ settings: globalSettings }));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;

    await expect(globalSettingsApi.save(globalSettings, signal)).resolves.toEqual({ settings: globalSettings });

    const requestInit = fetchMock.mock.calls[0]?.[1];
    expect(requestInit?.method).toBe('POST');
    expect(requestInit?.body).toBe(JSON.stringify({ settings: globalSettings }));
    expect(requestInit?.signal).toBe(signal);
});
