import { Delay } from '@kalex/dsh-core';
import type { CopyKey } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { discoverVscode, launchVscode } from '../../../worktreeApi.ts';
import type { WorkspaceEditTarget } from '../../manage-workspaces/models/WorkspaceEditTarget.ts';
import { createSnapshotStore } from '../../manage-workspaces/services/snapshotStore.ts';
import { vscodeErrorKey } from '../vscodeError.ts';

interface Pending {
    readonly kind: 'pending';
    readonly isLaunching: boolean;
    readonly close: () => void;
}

interface Choice {
    readonly kind: 'choose';
    readonly files: readonly string[];
    readonly selection: string;
    readonly isLaunching: boolean;
    readonly close: () => void;
    readonly setSelection: (file: string) => void;
    readonly submit: () => void;
}

type Denial = 'vscodeDisabled' | 'vscodeAccessDenied';

// Операцией владеет регистрация команды. Окно может отключиться и подключиться снова на любом этапе.
export function createVscodeWorkflow(denial: (workspaceId: string) => Denial | undefined) {
    const view = createSnapshotStore<Pending | Choice | undefined>(undefined);
    let active: (() => void) | undefined;
    let disposed = false;

    function start({ workspaceId, path }: WorkspaceEditTarget) {
        if (disposed || active || denial(workspaceId)) return;
        const controller = new AbortController();
        const { signal } = controller;
        let isLaunching = false;
        active = finish;
        const timer = setTimeout(() => view.set({ kind: 'pending', isLaunching, close }), Delay.Animation);

        function finish() {
            if (active !== finish) return;
            clearTimeout(timer);
            controller.abort();
            active = undefined;
            view.set(undefined);
        }

        function close() {
            if (!isLaunching) finish();
        }

        function fail(key: CopyKey, target: string) {
            if (signal.aborted) return;
            finish();
            console.error(`[workspace-manager] ${key}`);
            workspaceNotice('error', key, { path: target });
        }

        async function launch(token: string, file?: string) {
            if (signal.aborted || isLaunching) return;
            isLaunching = true;
            const target = file ?? path;
            try {
                const reason = denial(workspaceId);
                if (reason) return fail(reason, target);
                const current = view.getSnapshot();
                if (current) view.set({ ...current, isLaunching });
                if (signal.aborted) return;
                await launchVscode(workspaceId, token, file);
                finish();
            } catch (error) {
                fail(vscodeErrorKey(error instanceof Error ? error : undefined, 'vscodeLaunchFailed'), target);
            }
        }

        async function discover() {
            try {
                const { workspaceFiles: files, targetToken } = await discoverVscode(workspaceId, signal);
                if (signal.aborted) return;
                if (files.length <= 1) return launch(targetToken, files[0]);
                clearTimeout(timer);
                view.set({
                    kind: 'choose',
                    files,
                    selection: '',
                    isLaunching,
                    close,
                    setSelection(file) {
                        const current = view.getSnapshot();
                        if (!signal.aborted && !isLaunching && current?.kind === 'choose' && files.includes(file))
                            view.set({ ...current, selection: file });
                    },
                    submit() {
                        const current = view.getSnapshot();
                        if (current?.kind === 'choose' && current.selection) void launch(targetToken, current.selection);
                    }
                });
            } catch (error) {
                fail(vscodeErrorKey(error instanceof Error ? error : undefined, 'vscodeDiscoverFailed'), path);
            }
        }

        void discover();
    }

    function dispose() {
        disposed = true;
        active?.();
    }

    return { getSnapshot: view.getSnapshot, subscribe: view.subscribe, start, dispose };
}
