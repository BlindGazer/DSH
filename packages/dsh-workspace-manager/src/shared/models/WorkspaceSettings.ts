const directorySettings = ['enableTools', 'enableContextInjection', 'enforceReadOnly'] as const;
export const workspaceSettings = [...directorySettings, 'vscodeEnabled'] as const;
export type GlobalConfig = Record<(typeof directorySettings)[number], boolean>;
