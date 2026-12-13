import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { WorkspaceEditOverlayOptions } from '../hooks/useWorkspaceEditOverlay.ts';
import { useWorkspaceEditOverlay } from '../hooks/useWorkspaceEditOverlay.ts';
import type { WorkspaceEditActions } from '../models/WorkspaceEditActions.ts';
import { WorkspaceAddirModal } from './WorkspaceAddirModal.tsx';

export interface WorkspaceEditOverlayProps extends WorkspaceEditOverlayOptions, WorkspaceEditActions {
    readonly mobile: boolean;
    readonly t: Translate;
}

export function WorkspaceEditOverlay({
    editRequest,
    mobile,
    workspaceSnapshot,
    useWorkspaces,
    t,
    rename,
    removeWorkspace,
    pick
}: WorkspaceEditOverlayProps) {
    const editor = useWorkspaceEditOverlay({ editRequest, workspaceSnapshot, useWorkspaces });
    if (editor.target === undefined) return undefined;
    return (
        <WorkspaceAddirModal
            key={editor.target.workspaceId}
            target={editor.target}
            mobile={mobile}
            onClose={editor.close}
            t={t}
            rename={rename}
            removeWorkspace={removeWorkspace}
            pick={pick}
        />
    );
}
