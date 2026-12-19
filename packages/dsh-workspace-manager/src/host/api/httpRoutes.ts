import { existsSync, statSync } from 'node:fs';
import type { Context } from '@deepseek-ai/cordis';
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import type { ConfigEditor } from '@deepseek-ai/dsh-config-editor';
import { type DshLogger, NOOP_LOGGER } from '@kalex/dsh-logger-core';
import type { AddDirectoryOptions, WorkspaceDirectoriesService } from '../../shared/models/WorkspaceDirectories.ts';
import { type ResolvedConfig, resolveConfig } from '../config.ts';
import { canonicalizePath } from '../services/pathUtils.ts';

const actions = ['config', 'list', 'replace', 'add', 'remove', 'validate'] as const;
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

function response(data: object, status = 200) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function failure(error: string, status = 400) {
    return response({ ok: false, error }, status);
}

export function registerAddirRoutes(
    ctx: Context,
    service: WorkspaceDirectoriesService,
    config: ResolvedConfig = resolveConfig(),
    onVscodeChanged?: (enabled: boolean) => void,
    logger: DshLogger = NOOP_LOGGER
) {
    const configEntry = ctx.fiber.entry;
    let vscodeEnabled = config.vscodeEnabled;
    const saveConfig = async (body: Fields) => {
        const keys = ['enableTools', 'enableContextInjection', 'enforceReadOnly', 'vscodeEnabled'] as const;
        const updates = keys.filter(key => Object.hasOwn(body, key));
        if (!updates.length || updates.some(key => typeof body[key] !== 'boolean'))
            return failure('Configuration switches must be booleans');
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

    const route = (action: Action): ConnectionFetchRoute => ({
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
                    workspacePath = query?.get('workspacePath') ?? undefined,
                    sessionId = query?.get('sessionId') ?? undefined,
                    pathOrAlias,
                    path
                } = body;
                if (
                    workspacePath !== undefined &&
                    (typeof workspacePath !== 'string' || !workspacePath.trim() || workspacePath.includes('\0'))
                )
                    return failure('Invalid workspace path');
                if (sessionId !== undefined && typeof sessionId !== 'string') return failure('Invalid session id');
                switch (action) {
                    case 'list': {
                        const directories = workspacePath ? service.getDirectoriesForWorkspace(workspacePath) : service.list(sessionId);
                        return response({
                            ok: true,
                            directories,
                            ...(workspacePath && { workspacePath: canonicalizePath(workspacePath) })
                        });
                    }
                    case 'replace': {
                        if (!workspacePath || !Array.isArray(body.directories))
                            return failure('Workspace path and directories are required');
                        const directories: AddDirectoryOptions[] = [];
                        for (const item of body.directories) {
                            const options = directory(item);
                            if (options?.readOnly === undefined) return failure('Invalid directory fields');
                            directories.push(options);
                        }
                        try {
                            return response({ ok: true, directories: service.replaceWorkspaceDirectories(workspacePath, directories) });
                        } catch (error) {
                            return failure(error instanceof Error ? error.message : 'Invalid directory');
                        }
                    }
                    case 'add': {
                        const options = directory(body);
                        if (!options) return failure('Invalid directory fields');
                        const entry = workspacePath
                            ? await service.addDirectoryToWorkspace(workspacePath, options)
                            : await service.add(options, sessionId);
                        return response({ ok: true, entry });
                    }
                    case 'remove': {
                        if (typeof pathOrAlias !== 'string' || !pathOrAlias.trim()) return failure('Path or alias is required');
                        const removed = workspacePath
                            ? await service.removeDirectoryFromWorkspace(workspacePath, pathOrAlias)
                            : await service.remove(pathOrAlias, sessionId);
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
        for (const action of actions) scope.connection.fetch.register(route(action));
    });
}
