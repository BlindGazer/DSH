export interface PermissionFolder {
    readonly path: string;
    readonly primary: boolean;
    readonly readOnly: boolean;
}

export interface WorkspacePermissions {
    readonly workspaceId: string;
    readonly revision: string;
    readonly enforceReadOnly: boolean;
    readonly folders: readonly PermissionFolder[];
    readonly conflicts: readonly string[];
}
