import { existsSync, statSync } from 'node:fs';
import type { Context } from '@deepseek-ai/cordis';
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import type { ConfigEditor } from '@deepseek-ai/dsh-config-editor';
import { type DshLogger, NOOP_LOGGER } from '@kalex/dsh-logger-core';
import type { AddDirectoryOptions } from '../../shared/models/WorkspaceDirectories.ts';
import { workspaceSettings } from '../../shared/models/WorkspaceSettings.ts';
import { type ResolvedConfig, resolveConfig } from '../config.ts';
import { validId } from '../services/AddirStorage.ts';
import { canonicalizePath } from '../services/pathUtils.ts';
import type { WorkspaceDirectoriesServiceImpl } from '../services/WorkspaceDirectoriesService.ts';
import type { PermissionChange } from '../services/WorkspaceLinks.ts';

const actions = ['config', 'list', 'permissions', 'add', 'remove', 'validate'] as const;
type Action = (typeof actions)[number];
type Json = null | string | number | boolean | Json[] | Fields;
interface Fields {
    readonly [key: string]: Json;
}

function fields(value: Json | undefined): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function directory(value: Json): AddDirectoryOptions | undefined {
    if (!fields(value)) return undefined;
    const { path, alias, description, readOnly } = value;
    if (
        typeof path !== 'string' ||
        !path.trim() ||
        path.includes('\0') ||
        (alias !== undefined && typeof alias !== 'string') ||
        (description !== undefined && typeof description !== 'string') ||
        (readOnly !== undefined && typeof readOnly !== 'boolean')
    )
        return undefined;
    return { path, alias, description, readOnly };
}

function permissionChange(body: Fields): PermissionChange | undefined {
    const { revision, folders, confirmRoot } = body;
    if (typeof revision !== 'string' || Object.keys(body).length !== 3) return;
    if (typeof confirmRoot === 'string') return { revision, confirmRoot };
    if (!Array.isArray(folders)) return;
    const changes: { path: string; readOnly: boolean }[] = [];
    for (const folder of folders) {
        if (!fields(folder) || Object.keys(folder).length !== 2 || typeof folder.path !== 'string' || typeof folder.readOnly !== 'boolean')
            return;
        changes.push({ path: folder.path, readOnly: folder.readOnly });
    }
    return { revision, folders: changes };
}

function response(data: object, status = 200) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function failure(error: string, status = 400) {
    return response({ ok: false, error }, status);
}

export function registerAddirRoutes(
    ctx: Context,
    service: WorkspaceDirectoriesServiceImpl,
    config: ResolvedConfig = resolveConfig(),
    onVscodeChanged?: (enabled: boolean) => void,
    logger: DshLogger = NOOP_LOGGER
) {
    const configEntry = ctx.fiber.entry;
    let vscodeEnabled = config.vscodeEnabled;
    const saveConfig = async (body: Fields) => {
        const updates = workspaceSettings.filter(key => Object.hasOwn(body, key));
        const field = updates.find(key => typeof body[key] !== 'boolean');
        if (!updates.length || field) return response({ ok: false, error: 'Configuration switches must be booleans', field }, 400);
        const editor: ConfigEditor | undefined = ctx.get('configEditor');
        if (!editor || !configEntry) {
            logger.record({
                event: 'workspace-config-save-failed',
                level: 'error',
                operation: 'config',
                data: { code: 'editorUnavailable' }
            });
            return failure('Profile configuration editor is unavailable', 409);
        }
        try {
            await editor.edit(configEntry, current => ({ ...current, ...Object.fromEntries(updates.map(key => [key, body[key]])) }));
        } catch {
            logger.record({ event: 'workspace-config-save-failed', level: 'error', operation: 'config', data: { code: 'editRejected' } });
            return failure('Profile configuration could not be saved', 500);
        }
        if (typeof body.vscodeEnabled === 'boolean') {
            vscodeEnabled = body.vscodeEnabled;
            onVscodeChanged?.(vscodeEnabled);
        }
        return response({ ok: true });
    };

    const route = (action: Action, active: () => boolean): ConnectionFetchRoute => ({
        path: `/api/dsh-workspace-manager/${action}`,
        methods: action === 'config' || action === 'list' ? ['GET', 'POST'] : ['POST'],
        requestBody: 'buffered',
        fetch: async request => {
            try {
                if (request.method === 'GET' && action === 'config') return response({ ok: true, config: { ...config, vscodeEnabled } });
                if (
                    request.method === 'POST' &&
                    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
                ) {
                    return failure('Expected application/json', 415);
                }
                const body: Json | undefined = request.method === 'GET' ? {} : await request.json().catch(() => undefined);
                if (!fields(body)) return failure('Invalid request body');
                if (action === 'config') return await saveConfig(body);
                const query = action === 'list' ? new URL(request.url).searchParams : undefined;
                const {
                    workspaceId = query?.get('workspaceId') ?? undefined,
                    sessionId = query?.get('sessionId') ?? undefined,
                    pathOrAlias,
                    path
                } = body;
                if (body.workspacePath !== undefined || query?.has('workspacePath')) return failure('Select a workspace by id');
                if (workspaceId !== undefined && (typeof workspaceId !== 'string' || !validId(workspaceId) || sessionId !== undefined))
                    return failure('Invalid workspace id');
                if (sessionId !== undefined && typeof sessionId !== 'string') return failure('Invalid session id');
                switch (action) {
                    case 'list': {
                        const directories = workspaceId ? service.getDirectoriesForWorkspace(workspaceId) : service.list(sessionId);
                        return response({ ok: true, directories, workspaceId });
                    }
                    case 'permissions': {
                        if (!workspaceId) return failure('Workspace id required');
                        const change = permissionChange(body);
                        if (!change && Object.keys(body).length !== 1) return failure('Invalid permission fields');
                        try {
                            const permissions = await service.links.permissions(
                                workspaceId,
                                config.enforceReadOnly,
                                change,
                                () => active() && !request.signal.aborted
                            );
                            return response({ ok: true, permissions });
                        } catch {
                            logger.record({ event: 'workspace-api-failed', level: 'error', operation: action });
                            return failure('Cannot verify permissions. Reopen the workspace or restore a valid backup.', 409);
                        }
                    }
                    case 'add': {
                        const options = directory(body);
                        if (!options || workspaceId || !sessionId) return failure('Session directory required');
                        const entry = await service.add(options, sessionId);
                        return response({ ok: true, entry });
                    }
                    case 'remove': {
                        if (typeof pathOrAlias !== 'string' || !pathOrAlias.trim()) return failure('Path or alias is required');
                        if (workspaceId || !sessionId) return failure('Session directory required');
                        const removed = await service.remove(pathOrAlias, sessionId);
                        return response({ ok: true, removed });
                    }
                    case 'validate': {
                        if (typeof path !== 'string' || !path.trim() || path.includes('\0')) return failure('Path is required');
                        const exists = existsSync(path);
                        return response({
                            ok: true,
                            exists,
                            isDirectory: exists && statSync(path).isDirectory(),
                            canonicalPath: exists ? canonicalizePath(path) : undefined
                        });
                    }
                }
            } catch (error) {
                logger.record({ event: 'workspace-api-failed', level: 'error', operation: action });
                return failure(error instanceof Error ? error.message : 'Workspace operation failed', 500);
            }
        }
    });
    // В RC1 только точный маршрут Connection проверяет роль владельца до вызова обработчика.
    return ctx.inject(['connection'], scope => {
        let active = true;
        scope.effect(() => () => {
            active = false;
        });
        for (const action of actions) scope.connection.fetch.register(route(action, () => active));
    });
}
