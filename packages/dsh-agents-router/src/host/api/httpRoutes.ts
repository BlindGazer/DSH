import { PREFIX } from '../../shared/constants/index.ts';

interface ActionResult {
    readonly ok?: boolean;
    readonly status?: number;
    readonly error?: string;
}

type Settings = Record<string, object | string | number | boolean | null>;
interface RouterActions {
    globalSettings(): Promise<object>;
    state(sessionId: string): Promise<object>;
    audit(sessionId: string): Promise<ActionResult>;
    saveGlobalSettings(settings: Settings): Promise<ActionResult>;
    saveSettings(sessionId: string, settings: Settings): Promise<ActionResult>;
    refresh(sessionId: string): Promise<ActionResult>;
    reinitialize(sessionId: string): Promise<object>;
    reset(sessionId: string): Promise<ActionResult>;
    diagnose(sessionId: string, path: string): Promise<ActionResult>;
    openFile(sessionId: string, path: string, signal: AbortSignal): Promise<ActionResult>;
    workset(sessionId: string, action: string, path: string): Promise<ActionResult>;
    deleteAudit(sessionId: string): Promise<ActionResult>;
}

const methods = {
    'global-settings': ['GET', 'POST'],
    state: ['GET'],
    audit: ['GET'],
    'audit/delete': ['POST'],
    settings: ['POST'],
    refresh: ['POST'],
    reinitialize: ['POST'],
    reset: ['POST'],
    diagnose: ['POST'],
    'open-file': ['POST'],
    workset: ['POST']
} as const;

type Route = keyof typeof methods;
interface ConnectionRoute {
    readonly path: string;
    readonly methods: readonly ('GET' | 'POST')[];
    readonly requestBody: 'streaming';
    fetch(request: Request): Promise<Response>;
}

function json(payload: object, status = 200): Response {
    return Response.json(payload, { status, headers: { 'cache-control': 'no-store' } });
}

function result(value: ActionResult): Response {
    return value.ok === false ? json({ error: value.error ?? 'unknown error' }, value.status ?? 500) : json(value);
}

function sameOrigin({ headers }: Request): boolean {
    const site = headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return false;
    const origin = headers.get('origin');
    if (origin === null) return true;
    try {
        const source = new URL(origin);
        const host = headers.get('host');
        return Boolean(host) && source.host === new URL(`${source.protocol}//${host}`).host;
    } catch {
        return false;
    }
}

async function readJson(request: Request): Promise<Settings | Response> {
    const reader = request.body?.getReader();
    if (!reader) return json({ error: 'request body must be a JSON object' }, 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 64 * 1024) return json({ error: 'request body too large' }, 413);
            chunks.push(value);
        }
        const body: Settings | null = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return body && typeof body === 'object' && !Array.isArray(body) ? body : json({ error: 'request body must be a JSON object' }, 400);
    } catch {
        return json({ error: 'invalid JSON request body' }, 400);
    } finally {
        reader.releaseLock();
    }
}

async function dispatch(route: Route, request: Request, actions: RouterActions, signal: AbortSignal): Promise<Response> {
    if (route === 'state' || route === 'audit' || request.method === 'GET') {
        if (route === 'global-settings') return json(await actions.globalSettings());
        const id = new URL(request.url).searchParams.get('sessionId');
        if (!id) return json({ error: 'sessionId is required' }, 400);
        return result(route === 'state' ? await actions.state(id) : await actions.audit(id));
    }
    const body = await readJson(request);
    signal.throwIfAborted();
    if (body instanceof Response) return body;
    const { sessionId, settings, path, action } = body;
    if (route === 'global-settings' || route === 'settings') {
        if (!settings || typeof settings !== 'object' || Array.isArray(settings))
            return json({ error: 'settings must be a JSON object' }, 400);
        if (route === 'global-settings') return result(await actions.saveGlobalSettings(settings as Settings));
        if (typeof sessionId !== 'string' || !sessionId) return json({ error: 'sessionId is required' }, 400);
        return result(await actions.saveSettings(sessionId, settings as Settings));
    }
    if (typeof sessionId !== 'string' || !sessionId) return json({ error: 'sessionId is required' }, 400);
    switch (route) {
        case 'audit/delete':
            return result(await actions.deleteAudit(sessionId));
        case 'refresh':
            return result(await actions.refresh(sessionId));
        case 'reinitialize':
            return result(await actions.reinitialize(sessionId));
        case 'reset':
            return result(await actions.reset(sessionId));
        case 'diagnose':
        case 'open-file':
        case 'workset':
            if (typeof path !== 'string' || !path.trim()) return json({ error: 'path is required' }, 400);
            if (route === 'open-file') return result(await actions.openFile(sessionId, path, signal));
            if (route === 'diagnose') return result(await actions.diagnose(sessionId, path));
            if (action !== 'add' && action !== 'release') return json({ error: 'workset action must be "add" or "release"' }, 400);
            return result(await actions.workset(sessionId, action, path));
    }
}

// В RC1 точные маршруты Connection проверяют владельца до вызова обработчика.
export function routerRoutes(actions: RouterActions, lifetime: AbortSignal, onFailure: (route: Route) => void): ConnectionRoute[] {
    return (Object.keys(methods) as Route[]).map(route => ({
        path: `${PREFIX}/${route}`,
        methods: methods[route],
        requestBody: 'streaming',
        async fetch(request) {
            if (!sameOrigin(request)) return json({ error: 'cross-origin request denied' }, 403);
            const signal = AbortSignal.any([request.signal, lifetime]);
            try {
                signal.throwIfAborted();
                return await dispatch(route, request, actions, signal);
            } catch (error) {
                if (signal.aborted) return json({ error: 'request cancelled' }, 499);
                onFailure(route);
                return json({ error: error instanceof Error ? error.message : 'request failed' }, 500);
            }
        }
    }));
}
