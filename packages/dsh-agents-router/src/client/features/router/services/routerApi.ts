import type { RouterPostBody, RouterStateResponse } from '../../../../shared/models/RouterModels.ts';
import { InvalidRouterResponse } from '../../../app/routerLogger.ts';
import { request } from '../../../utils/api.ts';
import { readGlobalSettings } from '../../global-settings/globalSettingsApi.ts';
import { confirmedProjectSettings } from './projectSettings.ts';

interface AuditResponse {
    text: string;
    ok?: boolean;
}

export function checkedRouterState(body: RouterStateResponse | null, sessionId: string): RouterStateResponse {
    const globalSettings = readGlobalSettings(body?.globalSettings);
    if (
        !body ||
        body.sessionId !== sessionId ||
        !globalSettings ||
        !Number.isFinite(body.metrics?.estimatedTokens) ||
        !Number.isFinite(body.metrics?.tokenBudget) ||
        !Array.isArray(body.rules) ||
        !Array.isArray(body.skills) ||
        !Array.isArray(body.diagnostics) ||
        !Array.isArray(body.areas) ||
        !Array.isArray(body.coverage)
    ) {
        throw new InvalidRouterResponse('Invalid session state');
    }
    return { ...body, globalSettings, settings: confirmedProjectSettings(body) };
}

export interface RouterApi {
    loadState(sessionId: string, signal: AbortSignal): Promise<RouterStateResponse>;
    loadAudit(sessionId: string, signal: AbortSignal): Promise<AuditResponse>;
    post<T = void>(sessionId: string, route: string, body?: RouterPostBody, signal?: AbortSignal): Promise<T>;
}

export function createRouterApi(send: typeof request = request): RouterApi {
    return {
        loadState: (sessionId, signal) =>
            send<RouterStateResponse>(`/state?sessionId=${encodeURIComponent(sessionId)}`, {
                headers: { accept: 'application/json' },
                signal
            }),
        loadAudit: (sessionId, signal) =>
            send<AuditResponse>(`/audit?sessionId=${encodeURIComponent(sessionId)}`, {
                headers: { accept: 'application/json' },
                signal
            }),
        post: <T = void>(sessionId: string, route: string, body: RouterPostBody = {}, signal?: AbortSignal): Promise<T> =>
            send<T>(`/${route}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                body: JSON.stringify({ sessionId, ...body }),
                ...(signal ? { signal } : {})
            })
    };
}

export const routerApi = createRouterApi();
