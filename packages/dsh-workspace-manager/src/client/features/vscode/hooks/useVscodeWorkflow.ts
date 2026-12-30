import { Delay } from '@kalex/dsh-core';
import { useEffect, useRef, useState } from 'react';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { discoverVscode, launchVscode } from '../../../worktreeApi.ts';
import type { WorkspaceEditTarget } from '../../manage-workspaces/models/WorkspaceEditTarget.ts';
import type { SnapshotStore } from '../../manage-workspaces/services/snapshotStore.ts';
import { vscodeErrorKey } from '../vscodeError.ts';

type VscodeView =
    | { readonly kind: 'pending'; readonly target: WorkspaceEditTarget }
    | { readonly kind: 'choose'; readonly target: WorkspaceEditTarget; readonly files: readonly string[] };

export function useVscodeWorkflow(request: SnapshotStore<WorkspaceEditTarget | undefined>, target: WorkspaceEditTarget | undefined) {
    const [view, setView] = useState<VscodeView>();
    const [selection, setSelection] = useState('');
    const [isLaunching, setIsLaunching] = useState(false);
    const submitRef = useRef<((file: string) => void) | undefined>(undefined);

    useEffect(() => {
        if (target === undefined) return;
        const current = target;
        const controller = new AbortController();
        const { signal } = controller;
        const isCurrent = () => !signal.aborted && request.getSnapshot() === target;
        let launching = false;
        const pendingTimer = setTimeout(() => {
            if (isCurrent()) setView({ kind: 'pending', target: current });
        }, Delay.Animation);

        function fail(error: Error | undefined, fallback: 'vscodeDiscoverFailed' | 'vscodeLaunchFailed', path: string) {
            if (!isCurrent()) return;
            clearTimeout(pendingTimer);
            const key = vscodeErrorKey(error, fallback);
            console.error(`[workspace-manager] ${key}`);
            workspaceNotice('error', key, { path });
            setView(undefined);
            request.set(undefined);
        }

        async function launch(targetToken: string, file?: string) {
            if (!isCurrent() || launching) return;
            launching = true;
            setIsLaunching(true);
            try {
                await launchVscode(current.workspaceId, targetToken, file);
                if (isCurrent()) {
                    workspaceNotice('success', 'vscodeOpened', { title: 'vscodeTitle' });
                    setView(undefined);
                    request.set(undefined);
                }
            } catch (error) {
                fail(error instanceof Error ? error : undefined, 'vscodeLaunchFailed', file ?? current.path);
            } finally {
                if (!signal.aborted) setIsLaunching(false);
            }
        }

        async function discover() {
            try {
                const { workspaceFiles: files, targetToken } = await discoverVscode(current.workspaceId, signal);
                // Первый запуск эффекта в StrictMode уже отменен к моменту ответа.
                if (!isCurrent()) return;
                if (files.length <= 1) {
                    await launch(targetToken, files[0]);
                } else {
                    clearTimeout(pendingTimer);
                    submitRef.current = file => {
                        if (files.includes(file)) void launch(targetToken, file);
                    };
                    setSelection('');
                    setIsLaunching(false);
                    setView({ kind: 'choose', target: current, files });
                }
            } catch (error) {
                fail(error instanceof Error ? error : undefined, 'vscodeDiscoverFailed', current.path);
            }
        }

        void discover();
        return () => {
            controller.abort();
            clearTimeout(pendingTimer);
            submitRef.current = undefined;
        };
    }, [request, target]);

    return {
        view: view?.target === target ? view : undefined,
        selection,
        setSelection,
        isLaunching,
        submit: () => submitRef.current?.(selection),
        close: () => {
            if (view?.target === target && isLaunching) return;
            if (request.getSnapshot() === target) {
                setView(undefined);
                request.set(undefined);
            }
        }
    };
}
