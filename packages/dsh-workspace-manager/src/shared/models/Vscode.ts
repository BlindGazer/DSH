export interface VscodeDiscovery {
    readonly targetToken: string;
    readonly workspaceFiles: readonly string[];
}

export type VscodeErrorCode = 'accessDenied' | 'workspaceFileMissing' | 'vscodeUnavailable' | 'vscodeFailed' | 'vscodeDisabled';
