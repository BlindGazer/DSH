export interface PollingTimers {
    setTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
    clearTimeout(timer: ReturnType<typeof setTimeout>): void;
}

const defaultTimers: PollingTimers = {
    setTimeout: (callback, delay) => setTimeout(callback, delay),
    clearTimeout: timer => clearTimeout(timer)
};

export interface RouterPoller {
    schedule(succeeded: boolean): void;
    stop(): void;
}

export function startRouterPolling(
    reload: (signal: AbortSignal) => Promise<boolean>,
    getInterval: () => number,
    timers: PollingTimers = defaultTimers
): RouterPoller {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestController: AbortController | undefined;
    function cancel() {
        if (timer !== undefined) timers.clearTimeout(timer);
        timer = undefined;
        requestController?.abort();
        requestController = undefined;
    }
    // Ручное чтение заменяет прежний срок, даже если тот истёк до получения ответа.
    function schedule(succeeded: boolean) {
        if (stopped) return;
        cancel();
        timer = timers.setTimeout(() => void poll(), succeeded ? getInterval() : 10000);
    }
    async function poll(): Promise<void> {
        timer = undefined;
        const controller = new AbortController();
        requestController = controller;
        let succeeded = false;
        try {
            succeeded = await reload(controller.signal);
        } catch {
            succeeded = false;
        }
        if (requestController !== controller) return;
        requestController = undefined;
        schedule(succeeded);
    }
    void poll();
    return {
        schedule,
        stop() {
            stopped = true;
            cancel();
        }
    };
}
