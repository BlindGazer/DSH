import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { onTestFinished, vi } from 'vitest';
import { TestId } from '../src/index.ts';

export const card = `[data-testid="${TestId.Common.ModalCard}"]`;
export const backdrop = `[data-testid="${TestId.Common.ModalBackdrop}"]`;
export const queued = 'aside[data-queued]';
export const dismiss = `${queued} button:is([aria-label="Dismiss notification"], [aria-label="Закрыть уведомление"])`;
export const copy = `${queued} [data-testid="${TestId.Common.IconButton}"]:not([aria-label="Dismiss notification"], [aria-label="Закрыть уведомление"])`;
export const more = `${queued} [data-testid="${TestId.Common.Button}"]`;

export function installTestClock() {
    vi.useFakeTimers();
    onTestFinished(() => {
        vi.useRealTimers();
    });
}

export function advanceTime(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

export function press(key: string, shiftKey = false) {
    const event = new KeyboardEvent('keydown', { key, shiftKey, cancelable: true, bubbles: true });
    act(() => {
        document.activeElement?.dispatchEvent(event);
    });
    return event;
}

export function mountNotifications() {
    // Очередь живёт дольше всех React-корней. Изолируем её даже при падении до закрытия карточек.
    const key = Symbol.for('@kalex/dsh-core/notification-queue/v1');
    const previous = Object.getOwnPropertyDescriptor(document, key);
    Reflect.deleteProperty(document, key);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    function element(selector: string): HTMLElement {
        const target = container.querySelector<HTMLElement>(selector);
        if (!target) throw new Error(`Missing ${selector}`);
        return target;
    }

    function cleanup() {
        try {
            act(() => root.unmount());
        } finally {
            container.remove();
            window.getSelection()?.removeAllRanges();
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
            if (previous) Object.defineProperty(document, key, previous);
            else Reflect.deleteProperty(document, key);
        }
    }

    return { container, root, element, cleanup };
}
