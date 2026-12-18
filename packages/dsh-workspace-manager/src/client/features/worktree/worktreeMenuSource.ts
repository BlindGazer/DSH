import type { WorktreeRepository } from '../../../shared/models/Worktree.ts';
import type { WorkspaceManagerClientContext } from '../../models/WorkspaceManagerClientContext.ts';
import { inspectWorktrees } from '../../worktreeApi.ts';
import { createSnapshotStore } from '../manage-workspaces/services/snapshotStore.ts';

export function createWorktreeMenuSource(workspaceId: string, access: ReturnType<WorkspaceManagerClientContext['remoteAccess']['source']>) {
    const visible = createSnapshotStore(false);
    let repository: WorktreeRepository | undefined;
    let controller: AbortController | undefined;
    let releaseAccess: (() => void) | undefined;
    let subscriptions = 0;
    const reset = () => {
        controller?.abort();
        controller = undefined;
        repository = undefined;
        visible.set(false);
    };
    const refresh = () => {
        if (!access.getSnapshot()) return reset();
        if (controller) return;
        const current = new AbortController();
        controller = current;
        void inspectWorktrees(workspaceId, current.signal)
            .then(result => {
                if (current.signal.aborted) return;
                repository = !result.isLinkedWorktree && result.deletableCheckouts?.length ? result : undefined;
                visible.set(repository !== undefined);
            })
            .catch(() => undefined);
    };
    return {
        getSnapshot: visible.getSnapshot,
        getRepository: () => repository,
        subscribe(listener: () => void) {
            const unsubscribe = visible.subscribe(listener);
            if (++subscriptions === 1) {
                releaseAccess = access.subscribe(refresh);
                refresh();
            }
            return () => {
                unsubscribe();
                if (--subscriptions !== 0) return;
                releaseAccess?.();
                releaseAccess = undefined;
                reset();
            };
        }
    };
}
