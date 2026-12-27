import type { WorkspaceManagerClientContext } from '../../../models/WorkspaceManagerClientContext.ts';

export interface PermissionsRequest {
    readonly workspaceId: string;
    readonly displayTitle: string;
    readonly access: ReturnType<WorkspaceManagerClientContext['remoteAccess']['source']>;
}
