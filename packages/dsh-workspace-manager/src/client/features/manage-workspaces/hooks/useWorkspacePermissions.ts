import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PermissionFolder, WorkspacePermissions } from '../../../../shared/models/WorkspacePermissions.ts';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import type { PermissionsRequest } from '../models/PermissionsRequest.ts';
import { fetchWorkspacePermissions } from '../services/addirApi.ts';

export function useWorkspacePermissions({ workspaceId, access }: PermissionsRequest, onClose: () => void) {
    const allowed = useSyncExternalStore(access.subscribe, access.getSnapshot);
    const [result, setResult] = useState<WorkspacePermissions | 'failed'>();
    const [changes, setChanges] = useState<ReadonlyMap<string, boolean>>(() => new Map());
    const [confirmRoot, setConfirmRoot] = useState('');
    const [status, setStatus] = useState<'ready' | 'saving' | 'rejected'>('ready');
    const pending = useRef<AbortController | undefined>(undefined);
    const loading = result === undefined;
    const snapshot = result === 'failed' ? undefined : result;
    const conflicting = Boolean(snapshot?.conflicts.length);
    const canSave =
        status === 'ready' &&
        snapshot?.workspaceId === workspaceId &&
        (conflicting ? snapshot.conflicts.includes(confirmRoot) : changes.size > 0);

    useEffect(() => {
        if (!allowed) {
            pending.current?.abort();
            onClose();
        }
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

    useEffect(() => () => pending.current?.abort(), []);

    function reset(value?: WorkspacePermissions) {
        setChanges(new Map());
        setConfirmRoot('');
        setStatus('ready');
        setResult(value);
    }

    function toggle(folder: PermissionFolder, value: boolean) {
        if (folder.primary || conflicting || status !== 'ready') return;
        setChanges(previous => {
            const next = new Map(previous);
            if (folder.readOnly === value) next.delete(folder.path);
            else next.set(folder.path, value);
            return next;
        });
    }

    async function save() {
        if (!snapshot || !canSave || pending.current || !access.getSnapshot()) return;
        const controller = new AbortController();
        pending.current = controller;
        setStatus('saving');
        const { revision } = snapshot;
        const change = conflicting
            ? { revision, confirmRoot }
            : {
                  revision,
                  folders: snapshot.folders
                      .filter(folder => !folder.primary)
                      .map(({ path, readOnly }) => ({ path, readOnly: changes.get(path) ?? readOnly }))
              };
        try {
            const saved = await fetchWorkspacePermissions(workspaceId, controller.signal, change);
            if (controller.signal.aborted || !access.getSnapshot()) return;
            workspaceNotice('success', 'permissions', conflicting ? 'ownershipConfirmed' : 'permissionsSaved');
            if (conflicting) reset(saved);
            else onClose();
        } catch {
            // Даже при сетевом сбое запись могла пройти. Повторяем только чтение по явному запросу.
            if (!controller.signal.aborted) setStatus('rejected');
        } finally {
            pending.current = undefined;
        }
    }

    return {
        allowed,
        result,
        changes,
        toggle,
        conflicting,
        confirmRoot,
        setConfirmRoot,
        saving: status === 'saving',
        rejected: status === 'rejected',
        canSave,
        save,
        retry: () => reset(),
        close: () => {
            if (!pending.current) onClose();
        }
    };
}
