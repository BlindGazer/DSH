import type { Context } from '@deepseek-ai/cordis';
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import { type DshLogger, NOOP_LOGGER } from '@kalex/dsh-logger-core';
import { discoverVscodeWorkspaces, launchVscode, VscodeError } from '../services/VscodeService.ts';
import { pathIdentity, WorkspaceSelections, workspaceTarget } from '../services/WorkspaceTarget.ts';

interface VscodeRequest {
    readonly workspaceId?: string;
    readonly workspaceFile?: string;
    readonly targetToken?: string;
}

function response(value: object, status = 200): Response {
    return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

function text(value: string | undefined): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 32768 && !value.includes('\0');
}

export function registerVscodeRoutes(ctx: Context, enabled: () => boolean, logger: DshLogger = NOOP_LOGGER) {
    return ctx.inject(['connection', 'workspaceRegistry'], scope => {
        const { connection, workspaceRegistry } = scope;
        const discoveries = new WorkspaceSelections<ReadonlyMap<string, string>>();
        for (const action of ['discover', 'launch'] as const) {
            scope.effect(() =>
                connection.fetch.register({
                    path: `/api/dsh-workspace-vscode/${action}`,
                    methods: ['POST'],
                    requestBody: 'buffered',
                    fetch: async request => {
                        if (!enabled()) return response({ ok: false, code: 'vscodeDisabled' }, 403);
                        if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
                            return response({ ok: false }, 415);
                        }
                        const body: VscodeRequest | undefined = await request.json().catch(() => undefined);
                        if (!body || !text(body.workspaceId)) return response({ ok: false }, 400);
                        const file = body.workspaceFile;
                        if (file !== undefined && !text(file)) return response({ ok: false }, 400);
                        const target = workspaceTarget(workspaceRegistry, body.workspaceId);
                        if (!target) return response({ ok: false, code: 'accessDenied' }, 404);
                        const checkTarget = () => {
                            if (!enabled()) throw new VscodeError('vscodeDisabled');
                            if (workspaceTarget(workspaceRegistry, target.workspaceId)?.identity !== target.identity)
                                throw new VscodeError('workspaceFileMissing');
                        };
                        try {
                            if (action === 'discover') {
                                const files = await discoverVscodeWorkspaces(target.path);
                                const identities = new Map<string, string>();
                                for (const path of files) {
                                    const identity = pathIdentity(path, 'file');
                                    if (!identity) throw new VscodeError('workspaceFileMissing');
                                    identities.set(path, identity);
                                }
                                checkTarget();
                                return response({ ok: true, workspaceFiles: files, targetToken: discoveries.save(target, identities) });
                            }
                            const token = body.targetToken;
                            const discovery = text(token) ? discoveries.get(target, token) : undefined;
                            if (!discovery || (file === undefined ? discovery.size > 0 : !discovery.has(file))) {
                                throw new VscodeError('workspaceFileMissing');
                            }
                            // Приоритет корневых файлов и правила .gitignore могли измениться после поиска.
                            const current = await discoverVscodeWorkspaces(target.path);
                            if (file === undefined ? current.length > 0 : !current.includes(file))
                                throw new VscodeError('workspaceFileMissing');
                            const checkLaunch = () => {
                                checkTarget();
                                if (file !== undefined && pathIdentity(file, 'file') !== discovery.get(file))
                                    throw new VscodeError('workspaceFileMissing');
                            };
                            checkLaunch();
                            await launchVscode(target.path, file, checkLaunch);
                            return response({ ok: true });
                        } catch (error) {
                            const code = error instanceof VscodeError ? error.code : 'vscodeFailed';
                            if (code !== 'accessDenied') {
                                logger.record({
                                    event: 'workspace-vscode-failed',
                                    level: 'error',
                                    operation: action,
                                    data: { code }
                                });
                            }
                            return response(
                                { ok: false, code },
                                code === 'accessDenied' ? 404 : code === 'vscodeDisabled' ? 403 : code === 'vscodeFailed' ? 500 : 409
                            );
                        }
                    }
                } satisfies ConnectionFetchRoute)
            );
        }
    });
}
