import { Delay } from '@kalex/dsh-core';
import { createSnapshotStore } from '../../src/client/features/manage-workspaces/services/snapshotStore.ts';
import type { PermissionFolder } from '../../src/shared/models/WorkspacePermissions.ts';
import type { GlobalConfig } from '../../src/shared/models/WorkspaceSettings.ts';
import type { WorktreeCheckout, WorktreeDeletion, WorktreeInspection, WorktreeSelection } from '../../src/shared/models/Worktree.ts';
import { previewDestination, validFolder } from '../../src/shared/utils/worktreeDestination.ts';
import type { Scenario } from './constants/localizations/demo.ts';

const root = 'D:\\Git\\DSH\\plugins';
const main = { branch: 'main', path: 'D:\\Git\\worktrees\\main' };
const search = { branch: 'feature/search', path: 'D:\\Git\\worktrees\\search' };
const original = [main, { branch: null, path: 'D:\\Git\\worktrees\\detached' }];
const loadingDelay = Delay.AnimationShort * 3;
export const vscodeDelay = 4_000;

function failure(code: string, status = 409) {
    return Response.json({ ok: false, code }, { status });
}

// Демо проверяет только строку, не обращаясь к сетевому ресурсу или файловой системе.
function validBasePath(path: string): boolean {
    if (path.includes('\0')) return false;
    const unc = /^[\\/]{2}/.test(path);
    if (!unc && path.startsWith('/')) return !path.split('/').includes('..');
    if (!unc && !/^[a-z]:[\\/]/i.test(path)) return false;
    const parts = path.slice(unc ? 2 : 3).split(/[\\/]/);
    if (unc && (!parts[0] || parts[0].startsWith('.') || !parts[1])) return false;
    return parts.every(part => part === '' || validFolder(part));
}

export function createDemoApi() {
    const canCreate = createSnapshotStore(true);
    const canEdit = createSnapshotStore(true);
    const vscodeRequests = createSnapshotStore({ searches: 0, launches: 0, lastExample: '' });
    let scenario: Scenario = 'normal';
    let config = { enableTools: true, enableContextInjection: true, enforceReadOnly: true, vscodeEnabled: true };
    let rejectOnce = false;
    let conflicts: string[] = [];
    let readOnly = true;
    let trees: WorktreeCheckout[] = [...original];
    let branches = ['main', 'feature/free'];

    function choose(value: Scenario) {
        scenario = value;
        canCreate.set(value !== 'restricted');
        canEdit.set(true);
        rejectOnce = true;
        conflicts = value === 'conflict' || value === 'confirmationFailure' ? ['D:\\Git\\old', 'D:\\Archive\\plugins'] : [];
        readOnly = true;
        trees = value === 'empty' ? [] : value === 'locked' ? [main] : [...original];
        branches = ['main', 'feature/free'];
        if (value === 'removal' || value === 'dirty' || value === 'deleteDenied' || value === 'warning' || value === 'bothWarnings') {
            trees.unshift(search);
            branches.push(search.branch);
        }
    }

    function target(title: string) {
        const linked = scenario === 'linked';
        return { workspaceId: 'demo', displayTitle: linked ? `${title} / main` : title, path: linked ? main.path : root };
    }

    function repository(): WorktreeInspection {
        const empty = scenario === 'empty';
        const linked = scenario === 'linked';
        const branch = scenario === 'long' ? `feature/${'workspace-manager-reference-'.repeat(4)}search` : 'feature/DSH-0.4.0';
        return {
            targetToken: 'demo',
            currentBranch: empty ? null : linked ? 'main' : branch,
            isLinkedWorktree: linked,
            defaultBasePath: `${root}\\.worktrees`,
            branches: empty ? [] : [branch, ...branches],
            remoteBranches: empty ? [] : ['origin/main', 'origin/release', 'upstream/preview'],
            occupiedBranches: empty ? [] : [branch, ...trees.flatMap(item => item.branch ?? [])],
            checkouts: trees,
            deletableCheckouts: linked ? [] : trees.filter(tree => scenario !== 'locked' || tree.path !== main.path)
        };
    }

    function permissions(change: { confirmRoot?: string; folders?: PermissionFolder[] }) {
        if (!change.folders && !change.confirmRoot && scenario === 'permissionsFailure' && rejectOnce) {
            rejectOnce = false;
            return failure('unavailable');
        }
        if (change.confirmRoot && scenario === 'confirmationFailure' && rejectOnce) {
            rejectOnce = false;
            return failure('conflict');
        }
        if (change.confirmRoot && conflicts.includes(change.confirmRoot)) conflicts = [];
        if (change.folders && scenario === 'revoked') {
            canEdit.set(false);
            return failure('accessDenied');
        }
        if (change.folders && scenario === 'rejected' && rejectOnce) {
            rejectOnce = false;
            return failure('conflict');
        }
        const path = scenario === 'long' ? 'E:\\Development\\shared-workspaces\\workspace-manager-reference' : 'E:\\Dev\\DSH';
        readOnly = change.folders?.find(folder => folder.path === path)?.readOnly ?? readOnly;
        const folders = [{ path: target('').path, primary: true, readOnly: false }];
        if (scenario !== 'single') folders.push({ path, primary: false, readOnly });
        return Response.json({
            ok: true,
            permissions: { workspaceId: 'demo', revision: 'demo', enforceReadOnly: config.enforceReadOnly, conflicts, folders }
        });
    }

    function prepare(selection: WorktreeSelection) {
        if (scenario === 'changed') return failure('worktreeChanged');
        if (selection.mode === 'open')
            return trees.some(tree => tree.path === selection.path)
                ? Response.json({ ok: true, path: selection.path })
                : failure('worktreeMissing');
        if (!validFolder(selection.folderName)) return failure('invalidFolder');
        if (selection.mode === 'new' && repository().branches.includes(selection.branch)) return failure('branchExists');
        if (selection.branch.includes(' ') || selection.branch.includes('..')) return failure('invalidBranch');
        if (!validBasePath(selection.basePath)) return failure('invalidBasePath');
        const path = previewDestination(selection.basePath, selection.folderName);
        if (trees.some(tree => tree.path === path)) return failure('pathExists');
        trees.push({ path, branch: selection.branch });
        if (!branches.includes(selection.branch)) branches.push(selection.branch);
        return Response.json({ ok: true, path });
    }

    function remove(change: WorktreeDeletion) {
        const tree = repository().deletableCheckouts?.find(
            item => item.path === change.worktreePath && item.branch === change.expectedBranch
        );
        if (!tree || scenario === 'changed') return failure('worktreeChanged');
        if (scenario === 'dirty') return failure('worktreeDirty');
        if (scenario === 'deleteDenied' && rejectOnce) {
            rejectOnce = false;
            return new Response(null, { status: 403 });
        }
        if (scenario === 'ownershipConflict') return failure('ownershipConflict');
        if (scenario === 'mergeConflict' && change.mergeInto) return failure('mergeConflict');
        trees = trees.filter(item => item !== tree);
        const warnings = [];
        if (change.deleteBranch) {
            if (scenario === 'warning' || scenario === 'bothWarnings') warnings.push('branchDeleteFailed');
            else branches = branches.filter(name => name !== tree.branch);
        }
        if (scenario === 'bothWarnings' || (scenario === 'warning' && !change.deleteBranch)) warnings.push('workspaceDeleteFailed');
        return Response.json({ ok: true, result: { worktreeRemoved: true, warnings } });
    }

    async function vscode(route: 'vscode/discover' | 'vscode/launch', signal?: AbortSignal | null) {
        const example = scenario;
        const searchFiles = route === 'vscode/discover';
        const counter = searchFiles ? 'searches' : 'launches';
        const counts = vscodeRequests.getSnapshot();
        vscodeRequests.set({ ...counts, [counter]: counts[counter] + 1, lastExample: example });

        // Фиксируем исход запроса до задержки: пользователь может отменить поиск и сменить пример.
        const reject = rejectOnce && example === (searchFiles ? 'vscodeLateSearch' : 'vscodeLateLaunch');
        if (reject) rejectOnce = false;
        const slow = searchFiles
            ? example === 'vscodeSlowSearch'
            : example === 'vscodeSlowFolder' || example === 'vscodeSlowFile' || example === 'vscodeSlowChoice';
        const delay = slow || reject ? vscodeDelay : example === 'loading' ? loadingDelay : 0;
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        signal?.throwIfAborted();
        if (reject) return failure('vscodeFailed', 500);
        if (searchFiles) {
            if (example === 'vscodeSearch') return failure('vscodeFailed', 500);
            if (example === 'vscodeDenied') return failure('accessDenied', 404);
            const files = [`${root}\\plugins.code-workspace`, `${root}\\tests.workspace`];
            const folder = example === 'vscode' || example === 'vscodeFolder' || example === 'vscodeSlowFolder';
            const single = example === 'vscodeFile' || example === 'vscodeSlowFile' || example === 'vscodeLateLaunch';
            return Response.json({ ok: true, targetToken: 'demo', workspaceFiles: files.slice(0, folder ? 0 : single ? 1 : 2) });
        }
        if (example === 'changed') return failure('workspaceFileMissing');
        if (example === 'vscodeDisabled') return failure('vscodeDisabled', 403);
        if (example === 'vscodeLaunch') return failure('vscodeFailed', 500);
        return example === 'vscode' ? failure('vscodeUnavailable') : Response.json({ ok: true });
    }

    // Автономная страница: запросы клиента DSH обслуживаются только в памяти, без перехода к сети при ошибке.
    const request: typeof fetch = async (url, init) => {
        if (!(url instanceof URL)) throw new Error('Unexpected demo request');
        const route = url.pathname.split('/api/dsh-workspace-').at(1);
        if (route === 'vscode/discover' || route === 'vscode/launch') return vscode(route, init?.signal);
        const body = typeof init?.body === 'string' ? init.body : '{}';
        if (scenario === 'loading') await new Promise(resolve => setTimeout(resolve, loadingDelay));
        init?.signal?.throwIfAborted();
        switch (route) {
            case 'manager/config': {
                const reject =
                    init?.method === 'POST' ? scenario === 'settingsFailure' : scenario === 'pageLoad' || scenario === 'generalLoad';
                if (reject && rejectOnce) {
                    rejectOnce = false;
                    return failure('rejected');
                }
                const patch: Partial<GlobalConfig & { vscodeEnabled: boolean }> = JSON.parse(body);
                if (init?.method === 'POST' && scenario === 'settingsField' && rejectOnce) {
                    rejectOnce = false;
                    const field = 'vscodeEnabled' in patch ? 'vscodeEnabled' : 'enforceReadOnly';
                    return Response.json({ ok: false, field }, { status: 400 });
                }
                config = { ...config, ...patch };
                return Response.json({ ok: true, config });
            }
            case 'manager/permissions':
                return permissions(JSON.parse(body));
            case 'worktree/inspect':
                return scenario === 'git' ? failure('gitMissing') : Response.json({ ok: true, repository: repository() });
            case 'worktree/prepare':
                return prepare(JSON.parse(body).selection);
            case 'worktree/delete':
                return remove(JSON.parse(body));
            default:
                throw new Error('Unexpected demo route');
        }
    };

    function openSession() {
        if (scenario === 'retry' && rejectOnce) {
            rejectOnce = false;
            throw new Error('Demo session unavailable');
        }
    }

    return { choose, target, request, openSession, canCreate, canEdit, vscodeRequests };
}
