import type { OpenAICodexController } from './openAICodexRuntime.ts';

interface PollingEntry {
    readonly owners: Map<symbol, number>;
    timer: ReturnType<typeof setInterval> | undefined;
    delay: number;
    pending: AbortController | undefined;
    readonly refresh: () => void;
    readonly visibility: () => void;
}
const controllers = new WeakMap<OpenAICodexController, Map<string, PollingEntry>>();
const disposed = new WeakSet<OpenAICodexController>();
function schedule(entry: PollingEntry): void {
    if (entry.timer !== undefined) clearInterval(entry.timer);
    entry.timer = undefined;
    if (document.visibilityState !== 'visible' || entry.owners.size === 0) {
        entry.pending?.abort();
        entry.pending = undefined;
        return;
    }
    entry.delay = Math.min(...entry.owners.values());
    entry.timer = setInterval(entry.refresh, entry.delay);
}
function stop(entry: PollingEntry): void {
    entry.owners.clear();
    document.removeEventListener('visibilitychange', entry.visibility);
    schedule(entry);
}
export function disposeQuotaPolling(controller: OpenAICodexController): void {
    disposed.add(controller);
    controllers.get(controller)?.forEach(stop);
    controllers.delete(controller);
}
export function retainQuotaPolling(
    controller: OpenAICodexController,
    accountLabel: string,
    delay: number,
    startImmediately = false
): () => void {
    if (disposed.has(controller)) return () => undefined;
    let accounts = controllers.get(controller);
    if (!accounts) {
        accounts = new Map();
        controllers.set(controller, accounts);
    }
    let entry = accounts.get(accountLabel);
    if (!entry) {
        const created: PollingEntry = {
            owners: new Map(),
            timer: undefined,
            delay,
            pending: undefined,
            refresh: () => {
                if (document.visibilityState !== 'visible' || created.pending || !created.owners.size) return;
                const request = new AbortController();
                created.pending = request;
                void controller.pollUsage(accountLabel, request.signal).finally(() => {
                    if (created.pending === request) created.pending = undefined;
                });
            },
            visibility: () => {
                schedule(created);
                if (document.visibilityState === 'visible') created.refresh();
            }
        };
        entry = created;
        accounts.set(accountLabel, entry);
        document.addEventListener('visibilitychange', entry.visibility);
    }
    const firstOwner = entry.owners.size === 0;
    const owner = Symbol();
    entry.owners.set(owner, delay);
    if (entry.timer === undefined || entry.delay !== Math.min(...entry.owners.values())) schedule(entry);
    const account = controller.getSnapshot().snapshot?.accounts.find(candidate => candidate.accountLabel === accountLabel);
    if (startImmediately && firstOwner && account?.usageLimits.length === 0) entry.refresh();
    const retained = entry;
    return () => {
        if (!retained.owners.delete(owner)) return;
        if (!retained.owners.size) {
            stop(retained);
            accounts.delete(accountLabel);
        } else if (retained.delay !== Math.min(...retained.owners.values())) schedule(retained);
    };
}
