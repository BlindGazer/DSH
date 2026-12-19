import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ProviderRoute } from '../../../../shared/constants/runtime.ts';
import type { ModelDirectories, ModelSelectionSource, ModelSelectionState } from '../modelSelectionSource.ts';
import { type OpenAICodexController, useCodexState } from '../openAICodexRuntime.ts';
import { watchVisibility } from '../quotaPolling.ts';
import { useCodexAccountPolling } from './useCodexAccountPolling.ts';

const empty: ModelSelectionState = { current: null, routable: null };
const noSelection: ModelSelectionSource['store'] = { getSnapshot: () => empty, subscribe: () => () => undefined };
function sourceFor(directories: ModelDirectories, sessionId: string | undefined): ModelSelectionSource | undefined {
    if (!sessionId) return undefined;
    try {
        return directories.directoryFor(sessionId);
    } catch {
        return undefined;
    }
}
export function useCodexQuotaDock(controller: OpenAICodexController, directories: ModelDirectories, sessionId?: string) {
    const source = sourceFor(directories, sessionId);
    const store = source?.store ?? noSelection;
    const selection = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
    const state = useCodexState(controller);
    const route = selection.current?.provider === ProviderRoute ? selection.current.model : undefined;
    const selected = selection.routable === true ? route : undefined;
    // Возврат к той же модели после другого чата требует новой сверки.
    const visit = useMemo(() => ({ controller, sessionId, route, source }), [controller, sessionId, route, source]);
    const [check, setCheck] = useState<{ visit: typeof visit; previous: number; resumed: boolean }>();
    const account = state.snapshot?.accounts.find(
        item =>
            item.loggedIn &&
            selected?.startsWith(`${item.accountLabel}/`) &&
            item.models.some(model => model.enabled && `${item.accountLabel}/${model.id}` === selected)
    );
    useEffect(() => {
        if (!source) return;
        let closed = false;
        let resumed = document.visibilityState !== 'visible';
        const pending = route && controller.pendingSnapshot;
        let waiting = Boolean(pending);
        const start = () => {
            if (closed || waiting || document.visibilityState !== 'visible') return;
            waiting = true;
            void source.load().catch(() => undefined);
            if (!route) {
                stopWatching();
                return;
            }
            const previous = controller.snapshotRevision;
            void controller.load(true).then(() => {
                stopWatching();
                if (!closed) setCheck({ visit, previous, resumed });
            });
        };
        const stopWatching = watchVisibility(() => {
            resumed = true;
            start();
        });
        if (pending)
            void pending.then(() => {
                waiting = false;
                start();
            });
        else start();
        return () => {
            closed = true;
            stopWatching();
        };
    }, [controller, route, source, visit]);
    const phase =
        check?.visit !== visit || check.previous === controller.snapshotRevision ? 'waiting' : check.resumed ? 'resumed' : 'ready';
    useCodexAccountPolling(account, controller, account && selected?.slice(account.accountLabel.length + 1), phase);
    return { account, visible: Boolean(account?.usageLimits.length) };
}
