import type { workspaceSettings } from '../../../../shared/models/WorkspaceSettings.ts';

export class RejectedSetting extends Error {
    readonly field: (typeof workspaceSettings)[number];

    constructor(field: (typeof workspaceSettings)[number]) {
        super('Invalid workspace setting');
        this.field = field;
    }
}
