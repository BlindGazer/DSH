import type { OpenAICodexController } from './openAICodexRuntime.ts';

interface PollingEntry {
    readonly owners: Map<symbol, number>;
    timer: ReturnType<typeof setInterval> | undefined;
    delay: number;
    pending: AbortController | undefined;
    readonly refresh: () => Promise<void> | undefined;
    readonly unsubscribe: () => void;
}
const visibilityListeners = new Set<() => void>();
function onVisibility(): void {
    for (const listener of visibilityListeners) listener();
}
export function watchVisibility(listener: () => void): () => void {
    if (!visibilityListeners.size) document.addEventListener('visibilitychange', onVisibility);
    visibilityListeners.add(listener);
    return () => {
        if (visibilityListeners.delete(listener) && !visibilityListeners.size)
            document.removeEventListener('visibilitychange', onVisibility);
    };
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
    if (Number.isFinite(entry.delay)) entry.timer = setInterval(entry.refresh, entry.delay);
}
function stop(entry: PollingEntry): void {
    entry.owners.clear();
    entry.unsubscribe();
    schedule(entry);
}
export function disposeQuotaPolling(controller: OpenAICodexController): void {
    disposed.add(controller);
    controllers.get(controller)?.forEach(stop);
    controllers.delete(controller);
}
// После явного включения в списке нужна одна загрузка, а не таймер. Открытый чат или окно уже запрашивают её.
export function requestMissingQuota(controller: OpenAICodexController, accountLabel: string) {
    const account = controller.getSnapshot().snapshot?.accounts.find(item => item.accountLabel === accountLabel);
    if (!account?.loggedIn || !account.autoRefreshLimits || account.usageLimits.length || document.visibilityState !== 'visible') return;
    if (controllers.get(controller)?.has(accountLabel)) return;
    const release = retainQuotaPolling(controller, accountLabel, Infinity);
    const request = controllers.get(controller)?.get(accountLabel)?.refresh();
    if (request) void request.finally(release);
    else release();
    return release;
}
export function retainQuotaPolling(
    controller: OpenAICodexController,
    accountLabel: string,
    delay: number | undefined,
    startImmediately: boolean | 'resumed' = false
): () => void {
    if (disposed.has(controller)) return () => undefined;
    let accounts = controllers.get(controller);
    if (!accounts) {
        accounts = new Map();
        controllers.set(controller, accounts);
    }
    let entry = accounts.get(accountLabel);
    // Пока чат сверяет запись, он может удержать текущий запрос, но не начинать следующий.
    if (delay === undefined && !entry?.pending) return () => undefined;
    if (!entry) {
        const created: PollingEntry = {
            owners: new Map(),
            timer: undefined,
            delay: Infinity,
            pending: undefined,
            refresh: () => {
                if (document.visibilityState !== 'visible' || created.pending || !created.owners.size) return;
                const request = new AbortController();
                created.pending = request;
                return controller.pollUsage(accountLabel, request.signal).finally(() => {
                    if (created.pending === request) created.pending = undefined;
                });
            },
            unsubscribe: watchVisibility(() => {
                schedule(created);
                if (created.timer !== undefined) created.refresh();
            })
        };
        entry = created;
        accounts.set(accountLabel, entry);
    }
    const firstOwner = entry.owners.size === 0;
    const resume = startImmediately === 'resumed' && entry.timer === undefined;
    const owner = Symbol();
    entry.owners.set(owner, delay ?? Infinity);
    if (entry.timer === undefined || entry.delay !== Math.min(...entry.owners.values())) schedule(entry);
    const account = controller.getSnapshot().snapshot?.accounts.find(candidate => candidate.accountLabel === accountLabel);
    if (resume || (firstOwner && startImmediately && account?.usageLimits.length === 0)) entry.refresh();
    const retained = entry;
    return () => {
        if (!retained.owners.delete(owner)) return;
        if (!retained.owners.size) {
            stop(retained);
            accounts.delete(accountLabel);
        } else if (retained.delay !== Math.min(...retained.owners.values())) schedule(retained);
    };
}
