import { afterEach, expect, test, vi } from 'vitest';
import { startRouterPolling } from '../src/client/features/router/services/routerPolling.ts';

afterEach(() => {
    vi.useRealTimers();
});

test('uses the configured interval after success and clears the timer', async () => {
    vi.useFakeTimers();
    const reload = vi.fn((_signal: AbortSignal) => Promise.resolve(true));
    const { stop } = startRouterPolling(reload, () => 2000);

    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(2);

    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(reload).toHaveBeenCalledTimes(2);
});

test('uses the backoff interval after a failed reload', async () => {
    vi.useFakeTimers();
    const reload = vi.fn((_signal: AbortSignal) => Promise.reject(new Error('offline')));
    const { stop } = startRouterPolling(reload, () => 2000);

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(9999);
    expect(reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(2);

    stop();
});

test('manual results replace the only timer, including a late poll and cleanup', async () => {
    vi.useFakeTimers();
    const late = Promise.withResolvers<boolean>();
    const reload = vi.fn((_signal: AbortSignal) => Promise.resolve(true)).mockReturnValueOnce(late.promise);
    const active = startRouterPolling(reload, () => 3000);
    active.schedule(false);
    expect(reload.mock.calls[0]?.[0].aborted).toBe(true);
    late.resolve(true);
    await vi.advanceTimersByTimeAsync(9999);
    expect(reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(2);
    active.schedule(false);
    active.schedule(true);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(reload).toHaveBeenCalledTimes(3);
    active.stop();
    active.schedule(true);
    expect(vi.getTimerCount()).toBe(0);
});

test('aborts an in-flight reload and stops polling during cleanup', async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    const reload = vi.fn((signal: AbortSignal) => {
        requestSignal = signal;
        return new Promise<boolean>(resolve => signal.addEventListener('abort', () => resolve(false), { once: true }));
    });
    const { stop } = startRouterPolling(reload, () => 2000);

    expect(requestSignal?.aborted).toBe(false);
    stop();
    expect(requestSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(reload).toHaveBeenCalledTimes(1);
});
