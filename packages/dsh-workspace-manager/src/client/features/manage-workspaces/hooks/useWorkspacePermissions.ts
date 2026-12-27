import { useEffect, useState, useSyncExternalStore } from 'react';
import type { WorkspacePermissions } from '../../../../shared/models/WorkspacePermissions.ts';
import type { PermissionsRequest } from '../models/PermissionsRequest.ts';
import { fetchWorkspacePermissions } from '../services/addirApi.ts';

export function useWorkspacePermissions({ workspaceId, access }: PermissionsRequest, onClose: () => void) {
    const allowed = useSyncExternalStore(access.subscribe, access.getSnapshot);
    const [result, setResult] = useState<WorkspacePermissions | 'failed'>();
    const loading = result === undefined;

    useEffect(() => {
        if (!allowed) onClose();
    }, [allowed, onClose]);

    useEffect(() => {
        if (!allowed || !loading) return;
        const controller = new AbortController();
        void fetchWorkspacePermissions(workspaceId, controller.signal).then(
            permissions => {
                if (!controller.signal.aborted) setResult(permissions);
            },
            () => {
                if (!controller.signal.aborted) setResult('failed');
            }
        );
        return () => controller.abort();
    }, [allowed, workspaceId, loading]);

    return { allowed, result, retry: () => setResult(undefined) };
}
