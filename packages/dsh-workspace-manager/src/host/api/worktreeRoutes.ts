import type { Context } from '@deepseek-ai/cordis';
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import { type DshLogger, NOOP_LOGGER } from '@kalex/dsh-logger-core';
import type { WorkspaceDirectoriesService } from '../../shared/models/WorkspaceDirectories.ts';
import type { WorktreeDeletion, WorktreeSelection } from '../../shared/models/Worktree.ts';
import { canonicalizePath, isHarnessProfilePath, isSubPath } from '../services/pathUtils.ts';
import { pathIdentity, WorkspaceSelections, workspaceTarget } from '../services/WorkspaceTarget.ts';
import {
    deleteWorktree,
    inspectWorktreeRepository,
    prepareWorktree,
    WorktreeError,
    worktreeFailureDetails
} from '../services/WorktreeService.ts';

const prefix = '/api/dsh-workspace-worktree';

type Json = null | boolean | number | string | Json[] | Fields;
interface Fields {
    readonly [key: string]: Json | undefined;
}

interface InspectedCheckout {
    readonly identity: string;
    readonly deletable: boolean;
    readonly branch: string | null;
}

function isRecord(value: Json | undefined): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: Json | undefined): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 32768 && !value.includes('\0');
}

function parseSelection(value: Json | undefined): WorktreeSelection | undefined {
    if (!isRecord(value)) return undefined;
    const { mode, path, basePath, folderName, branch, sourceBranch } = value;
    if (mode === 'open' && text(path)) return { mode, path };
    if (!text(basePath) || !text(folderName) || !text(branch)) return undefined;
    if (mode === 'new' && text(sourceBranch)) {
        const { sourceRemote } = value;
        if (sourceRemote !== undefined && typeof sourceRemote !== 'boolean') return undefined;
        return { mode, basePath, folderName, branch, sourceBranch, ...(sourceRemote ? { sourceRemote } : {}) };
    }
    if (mode === 'existing') {
        const { originBranch } = value;
        if (originBranch !== undefined && !text(originBranch)) return undefined;
        return { mode, basePath, folderName, branch, ...(originBranch === undefined ? {} : { originBranch }) };
    }
    return undefined;
}

function parseDeletion(body: Fields): WorktreeDeletion | undefined {
    const { worktreePath, expectedBranch, deleteBranch, mergeInto } = body;
    if (!text(worktreePath) || (expectedBranch !== null && !text(expectedBranch))) return undefined;
    if (deleteBranch !== undefined && typeof deleteBranch !== 'boolean') return undefined;
    if (mergeInto !== undefined && !text(mergeInto)) return undefined;
    return {
        worktreePath,
        expectedBranch,
        ...(deleteBranch !== undefined && { deleteBranch }),
        ...(mergeInto !== undefined && { mergeInto })
    };
}

function response(value: object, status = 200): Response {
    return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function registerWorktreeRoutes(ctx: Context, service: Pick<WorkspaceDirectoriesService, 'list' | 'getDirectoriesForWorkspace'>, logger: DshLogger = NOOP_LOGGER) {
    return ctx.inject(['connection', 'workspaceRegistry'], scope => {
        const { connection, workspaceRegistry } = scope;
        const inspections = new WorkspaceSelections<ReadonlyMap<string, InspectedCheckout>>();
        const route = (action: 'inspect' | 'prepare' | 'delete'): ConnectionFetchRoute => ({
            path: `${prefix}/${action}`,
            methods: ['POST'],
            requestBody: 'buffered',
            fetch: async request => {
                // Exact Connection Fetch routes admit only an authenticated owner.
                if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
                    return response({ ok: false }, 415);
                }
                const body: Json | undefined = await request.json().catch(() => undefined);
                if (!isRecord(body) || !text(body.workspaceId)) return response({ ok: false }, 400);
                try {
                    const target = workspaceTarget(workspaceRegistry, body.workspaceId);
                    if (!target) return response({ ok: false, code: 'worktreeChanged' }, 404);
                    const checkTarget = () => {
                        if (workspaceTarget(workspaceRegistry, target.workspaceId)?.identity !== target.identity)
                            throw new WorktreeError('worktreeChanged');
                    };
                    const owners = new Set<string>([target.workspaceId]);
                    const checkWritable = (path: string): void => {
                        checkTarget();
                        if (isHarnessProfilePath(path) || canonicalizePath(path) !== path) throw new WorktreeError('readOnly');
                        let protectedPath: boolean;
                        try {
                            const dirs = [...service.list(), ...Array.from(owners).flatMap(id => service.getDirectoriesForWorkspace(id))];
                            protectedPath = dirs.some(dir => dir.readOnly && isSubPath(path, dir.path));
                        } catch (error) {
                            throw new WorktreeError('readOnly', { cause: error });
                        }
                        if (protectedPath) throw new WorktreeError('readOnly');
                    };
                    if (action === 'inspect') {
                        checkWritable(target.path);
                        const repository = await inspectWorktreeRepository(target.path);
                        const checkouts = new Map<string, InspectedCheckout>();
                        const deletable = new Set(repository.deletableCheckouts?.map(item => item.path));
                        for (const { path, branch } of repository.checkouts) {
                            const identity = pathIdentity(path, 'directory');
                            if (identity) checkouts.set(path, { identity, branch, deletable: deletable.has(path) });
                        }
                        checkWritable(target.path);
                        return response({ ok: true, repository: { ...repository, targetToken: inspections.save(target, checkouts) } });
                    }
                    const checkouts = text(body.targetToken) ? inspections.get(target, body.targetToken) : undefined;
                    const checkCheckout = (path: string, deletion?: WorktreeDeletion) => {
                        const checkout = checkouts?.get(path);
                        if (!checkout || checkout.identity !== pathIdentity(path, 'directory') ||
                            (deletion && (!checkout.deletable || checkout.branch !== deletion.expectedBranch)))
                            throw new WorktreeError('worktreeChanged');
                    };
                    if (action === 'delete') {
                        const deletion = parseDeletion(body);
                        if (deletion === undefined) return response({ ok: false }, 400);
                        checkCheckout(deletion.worktreePath, deletion);
                        for (const owner of await workspaceRegistry.findByMainDirectory(deletion.worktreePath)) owners.add(owner.id);
                        checkWritable(target.path);
                        const result = await deleteWorktree(target.path, deletion, path => {
                            if (path === deletion.worktreePath) checkCheckout(path, deletion);
                            checkWritable(path);
                        }, (code, error) => {
                            logger.record({
                                event: 'workspace-worktree-failed',
                                level: 'error',
                                operation: action,
                                data: {
                                    code,
                                    ...worktreeFailureDetails(error),
                                    deleteBranch: deletion.deleteBranch === true,
                                    mergeRequested: deletion.mergeInto !== undefined
                                }
                            });
                        });
                        return response({ ok: true, result });
                    }
                    const selection = parseSelection(body.selection);
                    if (selection === undefined) return response({ ok: false }, 400);
                    if (!checkouts) throw new WorktreeError('worktreeChanged');
                    if (selection.mode === 'open') checkCheckout(selection.path);
                    checkWritable(target.path);
                    const path = await prepareWorktree(target.path, selection, checkWritable);
                    if (selection.mode === 'open') checkCheckout(selection.path);
                    checkWritable(path);
                    return response({ ok: true, path });
                } catch (error) {
                    const code = error instanceof WorktreeError ? error.code : 'gitFailed';
                    const failed = code === 'gitFailed' || code === 'worktreeRemoveFailed' || code === 'mergeFailed';
                    if (failed || action === 'delete') {
                        logger.record({
                            event: 'workspace-worktree-failed',
                            level: 'error',
                            operation: action,
                            data: { code, ...(error instanceof Error ? worktreeFailureDetails(error) : {}) }
                        });
                    }
                    return response({ ok: false, code }, failed ? 500 : 409);
                }
            }
        });
        for (const action of ['inspect', 'prepare', 'delete'] as const) scope.effect(() => connection.fetch.register(route(action)));
    });
}
