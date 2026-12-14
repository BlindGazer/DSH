import { API_BASE } from '../../shared/constants/endpoints.ts';
import { ProxyInputError, type RawConfigCandidate, type RawProfileCandidate } from '../models/ProxyServiceContracts.ts';
import type { ProviderProxyController } from '../services/controller.ts';

interface ConnectionRoute {
    readonly path: string;
    readonly methods: readonly ('GET' | 'POST')[];
    readonly requestBody: 'streaming';
    fetch(request: Request): Promise<Response>;
}

export interface ConnectionHostContext {
    inject?(
        deps: readonly string[],
        callback: (scope: {
            effect(setup: () => () => void, label: string): void;
            readonly connection: { readonly fetch: { register(route: ConnectionRoute): () => Promise<void> } };
        }) => void
    ): void;
}

function json(payload: object, status = 200): Response {
    return Response.json(payload, { status, headers: { 'Cache-Control': 'no-store' } });
}

type JsonBodyValue = object | string | number | boolean | null;

export async function readJsonBody(request: Request): Promise<Record<string, JsonBodyValue>> {
    const reader = request.body?.getReader();
    if (!reader) throw new ProxyInputError('Request body must be a JSON object');
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 128 * 1024) throw new ProxyInputError('Request body too large');
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        // При раннем отказе Connection сам закрывает непрочитанный запрос после отправки ответа.
        reader.releaseLock();
    }
    try {
        const parsed: JsonBodyValue = JSON.parse(text + decoder.decode());
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, JsonBodyValue>;
    } catch {
        // Текст ошибки JSON.parse может включать часть запроса.
    }
    throw new ProxyInputError('Request body must be a JSON object');
}

function isSameOriginBrowserRequest({ headers }: Request): boolean {
    const site = headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return false;
    const userAgent = headers.get('user-agent') || '';
    if (/PowerShell|curl\/|Wget\/|python-requests|node-fetch|undici/i.test(userAgent)) return false;
    if (!site && !userAgent.includes('Mozilla/') && headers.get('x-kpp-client') !== 'dsh-web-ui') return false;
    const origin = headers.get('origin');
    try {
        if (origin === null) return true;
        const source = new URL(origin);
        const host = headers.get('host');
        return Boolean(host) && source.host === new URL(`${source.protocol}//${host}`).host;
    } catch {
        return false;
    }
}

const methods = {
    state: ['GET'],
    config: ['POST'],
    export: ['GET', 'POST'],
    import: ['POST'],
    bind: ['POST'],
    test: ['POST']
} as const;

type Action = keyof typeof methods;

async function handle(action: Action, request: Request, controller: ProviderProxyController): Promise<Response> {
    const body = request.method === 'POST' ? await readJsonBody(request) : {};
    switch (action) {
        case 'state':
            return json({ ok: true, ...(await controller.refreshRouting()) });
        case 'config':
            if (!Array.isArray(body.profiles)) throw new ProxyInputError('Failed to save proxy configuration');
            return json({ ok: true, ...(await controller.updateConfig(body as RawConfigCandidate)) });
        case 'export':
            return json({
                ok: true,
                exportData: controller.exportConfig({
                    includeCredentials: Boolean(body.includeCredentials),
                    password: typeof body.password === 'string' ? body.password : ''
                })
            });
        case 'import':
            return json({ ok: true, ...(await controller.importConfig(body as RawConfigCandidate)) });
        case 'bind': {
            if (typeof body.providerId !== 'string' || !body.providerId) throw new ProxyInputError('providerId is required');
            const profileId = typeof body.profileId === 'string' ? body.profileId : null;
            return json({ ok: true, ...(await controller.bindProvider(body.providerId, profileId)) });
        }
        case 'test': {
            const raw = (body.profile ?? {}) as RawProfileCandidate;
            const profile = controller.resolveProfileWithSecrets({ id: 'test-profile', name: 'Test Profile', ...raw });
            if (!profile) return json({ ok: false, tcpOk: false, httpOk: false, failureReason: 'testInvalidProxyAddress' }, 400);
            return json(await controller.testConnection(profile, typeof body.testUrl === 'string' ? body.testUrl : undefined));
        }
    }
}

export function registerHttpRoutes(
    ctx: ConnectionHostContext,
    controller: ProviderProxyController,
    onError: (action: Action) => void
): void {
    // В RC1 точные маршруты Connection доступны только владельцу и снимаются вместе с контекстом регистрации.
    ctx.inject?.(['connection'], scope => {
        for (const action of Object.keys(methods) as Action[]) {
            scope.connection.fetch.register({
                path: `${API_BASE}/${action}`,
                methods: methods[action],
                requestBody: 'streaming',
                async fetch(request) {
                    if (!isSameOriginBrowserRequest(request))
                        return json({ ok: false, error: 'Forbidden: access restricted to DSH Web GUI' }, 403);
                    try {
                        return await handle(action, request, controller);
                    } catch (error) {
                        const invalid = error instanceof ProxyInputError;
                        if (!invalid) onError(action);
                        if (action === 'test')
                            return json(
                                { ok: false, tcpOk: false, httpOk: false, failureReason: 'testRequestFailed' },
                                invalid ? 400 : 500
                            );
                        return invalid ? json({ ok: false, error: error.message }, 400) : json({ ok: false }, 500);
                    }
                }
            });
        }
    });
}
