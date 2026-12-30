import type { CopyKey } from '../shared/constants/localizations/WorkspaceManagerLocalization.ts';

// Клиент показывает только известные причины своей операции, без текста ответа сервера.
export function createWorkspaceErrorResolver(reasons: Readonly<Record<string, CopyKey>>) {
    return (error: Error | undefined, fallback: CopyKey): CopyKey => {
        const code = error && 'code' in error ? error.code : undefined;
        if (typeof code !== 'string' || !Object.hasOwn(reasons, code)) return fallback;
        return reasons[code] ?? fallback;
    };
}
