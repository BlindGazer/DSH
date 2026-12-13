import { useSyncExternalStore } from 'react';
import type { WorkspaceEditTarget } from '../models/WorkspaceEditTarget.ts';
import type { SnapshotStore } from '../services/snapshotStore.ts';

export interface WorkspaceEditOverlayOptions {
    readonly editRequest: SnapshotStore<WorkspaceEditTarget | undefined>;
}

export function useWorkspaceEditOverlay({ editRequest }: WorkspaceEditOverlayOptions) {
    const target = useSyncExternalStore(editRequest.subscribe, editRequest.getSnapshot);
    return { target, close: () => editRequest.set(undefined) };
}
