import type { VscodeDiscovery } from '../shared/models/Vscode.ts';
import type { WorktreeDeletionWarning, WorktreeInspection, WorktreeSelection } from '../shared/models/Worktree.ts';

type Json = null | boolean | number | string | Json[] | JsonRecord;
interface JsonRecord {
    readonly [key: string]: Json | undefined;
}

function isRecord(value: Json | undefined): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: Json | undefined): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function isBranch(value: Json | undefined): value is string | null {
    return value === null || isText(value);
}

function parseCheckout(checkout: Json) {
    if (!isRecord(checkout) || !isText(checkout.path) || !isBranch(checkout.branch)) throw new Error('Invalid worktree checkout');
    return { path: checkout.path, branch: checkout.branch };
}

function parseRepository(value: Json | undefined): WorktreeInspection {
    if (isRecord(value)) {
        const { currentBranch, defaultBasePath, branches, occupiedBranches, checkouts, isLinkedWorktree } = value;
        if (
            isText(value.targetToken) &&
            typeof isLinkedWorktree === 'boolean' &&
            isBranch(currentBranch) &&
            isText(defaultBasePath) &&
            Array.isArray(branches) &&
            branches.every(isText) &&
            Array.isArray(occupiedBranches) &&
            occupiedBranches.every(isText) &&
            Array.isArray(checkouts)
        ) {
            const registered = checkouts.map(parseCheckout);
            const deletable = Array.isArray(value.deletableCheckouts) ? value.deletableCheckouts.map(parseCheckout) : [];
            const branchesByPath = new Map(registered.map(item => [item.path, item.branch]));
            if (
                branchesByPath.size !== registered.length ||
                new Set(deletable.map(item => item.path)).size !== deletable.length ||
                deletable.some(item => branchesByPath.get(item.path) !== item.branch)
            )
                throw new Error('Invalid worktree repository');
            return {
                targetToken: value.targetToken,
                currentBranch,
                isLinkedWorktree,
                defaultBasePath,
                branches,
                ...(Array.isArray(value.remoteBranches) && value.remoteBranches.every(isText)
                    ? { remoteBranches: value.remoteBranches }
                    : {}),
                occupiedBranches,
                checkouts: registered,
                ...(Array.isArray(value.deletableCheckouts) ? { deletableCheckouts: deletable } : {})
            };
        }
    }
    throw new Error('Invalid worktree repository');
}

async function request(route: string, body: object, signal?: AbortSignal): Promise<JsonRecord> {
    const response = await fetch(new URL(`api/dsh-workspace-${route}`, document.baseURI), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        ...(signal === undefined ? {} : { signal })
    });
    if (response.status === 401 || response.status === 403) {
        // У Connection и отключённой команды один статус 403, но только маршрут редактора сообщает причину.
        if (response.status === 403 && route.startsWith('vscode/') && response.headers.get('content-type')?.includes('application/json')) {
            const result: Json = await response.json().catch(() => null);
            if (isRecord(result) && result.ok === false && result.code === 'vscodeDisabled')
                throw Object.assign(new Error('VS Code disabled'), { code: result.code });
        }
        throw Object.assign(new Error('Workspace access denied'), { code: 'accessDenied' });
    }
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Worktree API unavailable');
    const result: Json = await response.json();
    if (!isRecord(result)) throw new Error('Invalid worktree response');
    if (!response.ok || result.ok !== true) throw Object.assign(new Error('Worktree request failed'), { code: result.code });
    return result;
}

export async function inspectWorktrees(workspaceId: string, signal?: AbortSignal): Promise<WorktreeInspection> {
    return parseRepository((await request('worktree/inspect', { workspaceId }, signal)).repository);
}

export async function prepareWorktree(workspaceId: string, selection: WorktreeSelection, targetToken: string): Promise<string> {
    const { path } = await request('worktree/prepare', { workspaceId, selection, targetToken });
    if (!isText(path)) throw new Error('Invalid worktree path');
    return path;
}

interface DeleteWorktreeRequest {
    readonly targetToken: string;
    readonly worktreePath: string;
    readonly expectedBranch: string | null;
    readonly deleteBranch: boolean;
    readonly mergeInto?: string;
}

function isDeletionWarning(value: Json): value is WorktreeDeletionWarning {
    return value === 'branchDeleteFailed' || value === 'mergeCleanupFailed' || value === 'workspaceDeleteFailed';
}

export async function deleteWorktree(workspaceId: string, input: DeleteWorktreeRequest): Promise<readonly WorktreeDeletionWarning[]> {
    const { result } = await request('worktree/delete', { workspaceId, ...input });
    if (
        !isRecord(result) ||
        result.worktreeRemoved !== true ||
        !Array.isArray(result.warnings) ||
        !result.warnings.every(isDeletionWarning)
    ) {
        throw new Error('Invalid worktree removal result');
    }
    return result.warnings;
}

export async function discoverVscode(workspaceId: string, signal?: AbortSignal): Promise<VscodeDiscovery> {
    const { workspaceFiles, targetToken } = await request('vscode/discover', { workspaceId }, signal);
    if (!isText(targetToken) || !Array.isArray(workspaceFiles) || !workspaceFiles.every(isText)) throw new Error('Invalid workspace files');
    return { workspaceFiles, targetToken };
}

export async function launchVscode(workspaceId: string, targetToken: string, workspaceFile?: string): Promise<void> {
    await request('vscode/launch', { workspaceId, targetToken, workspaceFile });
}
