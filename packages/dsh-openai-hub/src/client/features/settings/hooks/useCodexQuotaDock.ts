import { useEffect, useSyncExternalStore } from 'react';
import { ProviderRoute } from '../../../../shared/constants/runtime.ts';
import type { ModelDirectories, ModelSelectionSource, ModelSelectionState } from '../modelSelectionSource.ts';
import { type OpenAICodexController, useCodexState } from '../openAICodexRuntime.ts';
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
    const selected = selection.routable === true && selection.current?.provider === ProviderRoute ? selection.current : undefined;
    const account = state.snapshot?.accounts.find(
        item =>
            item.loggedIn &&
            selected?.model.startsWith(`${item.accountLabel}/`) &&
            item.models.some(model => model.enabled && `${item.accountLabel}/${model.id}` === selected.model)
    );
    useEffect(() => {
        if (source) void source.load().catch(() => undefined);
    }, [source]);
    const selectedRoute = selected?.model;
    useEffect(() => {
        if (selectedRoute && !controller.getSnapshot().snapshot) void controller.load(true);
    }, [controller, selectedRoute]);
    useCodexAccountPolling(account, controller, account && selectedRoute?.slice(account.accountLabel.length + 1));
    return { account, visible: Boolean(account?.usageLimits.length) };
}
