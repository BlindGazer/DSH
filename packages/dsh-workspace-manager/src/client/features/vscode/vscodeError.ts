import type { CopyKey } from '../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import type { VscodeErrorCode } from '../../../shared/models/Vscode.ts';
import { createWorkspaceErrorResolver } from '../../workspaceErrorKey.ts';

// Для vscodeFailed оставляем причину конкретного этапа: поиск или запуск.
export const vscodeErrorKey = createWorkspaceErrorResolver({
    accessDenied: 'vscodeAccessDenied',
    workspaceFileMissing: 'vscodeTargetChanged',
    vscodeDisabled: 'vscodeDisabled',
    vscodeUnavailable: 'vscodeUnavailable'
} satisfies Record<Exclude<VscodeErrorCode, 'vscodeFailed'>, CopyKey>);
