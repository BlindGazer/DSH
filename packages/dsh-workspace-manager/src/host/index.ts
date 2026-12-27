/**
 * Multi-Directory Workspace plugin entry for DeepSeek Harness.
 * Inspired by Codex (--add-dir) and Google Antigravity (active multi-root workspaces).
 *
 * @module dsh-plugin-workspace-directories
 */

import { type Context, Service } from '@deepseek-ai/cordis';
import type { PreStepDecision } from '@deepseek-ai/dsh-agent';
import { createOptionalLogger } from '@kalex/dsh-logger-core';
import type { AddDirectoryOptions, AddirService, LinkedDirectory } from '../shared/models/WorkspaceDirectories.ts';
import { registerAddirRoutes } from './api/httpRoutes.ts';
import { registerVscodeRoutes } from './api/vscodeRoutes.ts';
import { registerWorktreeRoutes } from './api/worktreeRoutes.ts';
import { Config, type ConfigSchema, resolveConfig } from './config.ts';
import {
    createWorkspaceDirectoriesMessage,
    getWorkspaceDirectoriesFingerprint,
    isWorkspaceDirectoriesMessage
} from './context/workspaceDirectoriesContext.ts';
import { registerWriteGuard } from './security/writeGuard.ts';
import { WorkspaceDirectoriesServiceImpl } from './services/WorkspaceDirectoriesService.ts';
import { createAddTool, createListTool, createRemoveTool } from './tools/workspaceDirectoryTools.ts';

export type * from '../shared/models/WorkspaceDirectories.ts';
export * from './config.ts';
export * from './context/workspaceDirectoriesContext.ts';
export * from './security/workspaceAccessGuard.ts';
export * from './services/WorkspaceDirectoriesService.ts';
export * from './tools/workspaceDirectoryTools.ts';

export const name = 'dsh-workspace-manager';

/**
 * Service Provider wrapping WorkspaceDirectoriesServiceImpl for Cordis.
 */
export class AddirProvider extends Service implements AddirService {
    // Annotated so the emitted declaration names a public schema type rather than
    // inferring one that reaches into schemastery's internal cosmokit types.
    static Config: ConfigSchema = Config;

    private readonly impl: WorkspaceDirectoriesServiceImpl;
    private readonly contextState = new Map<string, { turn: number; fingerprint: string }>();

    constructor(ctx: Context, config: Config = {}) {
        super(ctx, 'dsh-workspace-manager');
        const resolved = resolveConfig(config);
        // Cordis возвращает новую обёртку при каждом get. Храним одну на время подключения реестра.
        let registry: Context['workspaceRegistry'] | undefined;
        this.impl = new WorkspaceDirectoriesServiceImpl(resolved, undefined, undefined, () => registry);
        ctx.inject(['workspaceRegistry'], async scope => {
            const current = scope.workspaceRegistry;
            registry = current;
            scope.effect(() => () => {
                if (registry === current) registry = undefined;
            });
            try {
                await this.impl.links.migrate(() => registry === current);
            } catch {
                console.error('[workspace-manager] Cannot migrate workspace storage. Check the backup before retrying.');
            }
        });
        if (resolved.enableTools) {
            ctx.inject(['tools'], toolsCtx => {
                toolsCtx.effect(() => toolsCtx.tools.register(createListTool(this, 'addir_list')));
                toolsCtx.effect(() => toolsCtx.tools.register(createAddTool(this, 'addir_add')));
                toolsCtx.effect(() => toolsCtx.tools.register(createRemoveTool(this, 'addir_remove')));
            });
        }

        // Context injection: inject Active Workspace Directories into agent turns
        if (resolved.enableContextInjection) {
            ctx.on('agent/pre-step', async ({ agent, turn }, next): Promise<PreStepDecision> => {
                const decision = await next();
                if (decision.kind === 'reject') {
                    return decision;
                }

                const sessionId = agent.session.id;
                // Infer nothing from the process working directory: on Desktop that is the Host's
                // own profile directory, which is not a workspace.
                const cwd = ctx.get('workingDirectory')?.get(agent.session) ?? agent.session.header.cwd;
                if (cwd !== undefined) this.setPrimary(cwd, sessionId);

                let dirs: readonly LinkedDirectory[];
                try {
                    dirs = this.list(sessionId);
                } catch {
                    // Непроверенный список не подставляем в чат. Проверка записи по-прежнему обязательна.
                    console.error('[workspace-manager] Cannot load workspace directories');
                    logger.record({ event: 'workspace-api-failed', level: 'error', operation: 'context' });
                    this.contextState.delete(sessionId);
                    return { ...decision, messages: decision.messages.filter(m => !isWorkspaceDirectoriesMessage(m)) };
                }
                const contextMsg = createWorkspaceDirectoriesMessage(dirs);
                if (!contextMsg) {
                    this.contextState.delete(sessionId);
                    return { ...decision, messages: decision.messages.filter(m => !isWorkspaceDirectoriesMessage(m)) };
                }

                const fingerprint = getWorkspaceDirectoriesFingerprint(dirs);
                const previous = this.contextState.get(sessionId);
                // Сообщение шага не является надежным признаком отсутствия контекста:
                // Host может передавать базовый массив, не включая ранее внедренный блок.
                const shouldInject = previous === undefined || previous.turn !== turn || previous.fingerprint !== fingerprint;

                if (!shouldInject) return decision;

                this.contextState.set(sessionId, { turn, fingerprint });
                const filteredMessages = decision.messages.filter(m => !isWorkspaceDirectoriesMessage(m));
                return {
                    ...decision,
                    messages: [contextMsg, ...filteredMessages]
                };
            });
        }

        ctx.on('agent/disposed', ({ agent }) => {
            this.contextState.delete(agent.session.id);
        });

        if (resolved.enforceReadOnly) registerWriteGuard(ctx, this.impl);

        // Register Web API routes
        let vscodeEnabled = resolved.vscodeEnabled;
        const logger = createOptionalLogger(ctx, '@kalex/dsh-workspace-manager');
        registerAddirRoutes(
            ctx,
            this.impl,
            resolved,
            enabled => {
                vscodeEnabled = enabled;
            },
            logger
        );
        registerWorktreeRoutes(ctx, this.impl, logger);
        registerVscodeRoutes(ctx, () => vscodeEnabled, logger);
    }

    list(sessionId?: string) {
        return this.impl.list(sessionId);
    }

    listForWrite(sessionId?: string) {
        return this.impl.listForWrite(sessionId);
    }

    get(pathOrAlias: string, sessionId?: string) {
        return this.impl.get(pathOrAlias, sessionId);
    }

    add(options: AddDirectoryOptions, sessionId?: string) {
        return this.impl.add(options, sessionId);
    }

    remove(pathOrAlias: string, sessionId?: string) {
        return this.impl.remove(pathOrAlias, sessionId);
    }

    resolvePath(target: string, sessionId?: string) {
        return this.impl.resolvePath(target, sessionId);
    }

    isUnderWorkspace(targetPath: string, sessionId?: string) {
        return this.impl.isUnderWorkspace(targetPath, sessionId);
    }

    isReadOnly(targetPath: string, sessionId?: string) {
        return this.impl.isReadOnly(targetPath, sessionId);
    }

    setPrimary(cwd: string, sessionId?: string) {
        return this.impl.setPrimary(cwd, sessionId);
    }

    getDirectoriesForWorkspace(workspaceId: string) {
        return this.impl.getDirectoriesForWorkspace(workspaceId);
    }

    addDirectoryToWorkspace(workspaceId: string, options: AddDirectoryOptions) {
        return this.impl.addDirectoryToWorkspace(workspaceId, options);
    }

    removeDirectoryFromWorkspace(workspaceId: string, pathOrAlias: string) {
        return this.impl.removeDirectoryFromWorkspace(workspaceId, pathOrAlias);
    }

    replaceWorkspaceDirectories(workspaceId: string, directories: readonly AddDirectoryOptions[]) {
        return this.impl.replaceWorkspaceDirectories(workspaceId, directories);
    }
}

/**
 * Standard Cordis plugin entry function.
 */
export function apply(ctx: Context, config: Config = {}): AddirProvider {
    return new AddirProvider(ctx, config);
}

export { AddirProvider as WorkspaceDirectoriesProvider };
export default AddirProvider;
