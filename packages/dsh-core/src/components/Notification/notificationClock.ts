import { advanceNotification, type NotificationSession, type QueueView } from './notificationQueue.ts';

// Только показанный текст держит таймер и подписки. При замене текста или владельца сохраняем остаток.
export function trackNotificationTime(text: HTMLElement, entry: QueueView['entries'][number], session: NotificationSession) {
    const doc = text.ownerDocument;
    const view = doc.defaultView;
    const notice = text.closest('aside[data-queued]');
    if (!view || !notice || session.manual) return;

    const duration = entry.severity === 'info' || entry.severity === 'success' ? 5000 : 10000;
    const listeners = new view.AbortController();
    const { signal } = listeners;
    let hovered = notice.matches(':hover');
    let timer: number | undefined;
    let deadline = 0;

    const stop = () => {
        if (timer === undefined) return;
        view.clearTimeout(timer);
        timer = undefined;
        session.remaining = Math.max(0, deadline - view.performance.now());
    };
    const detach = () => {
        stop();
        listeners.abort();
        if (session.refreshClock === refresh) delete session.refreshClock;
    };
    const paused = () => {
        if (doc.hidden || hovered || notice.contains(doc.activeElement) || session.pending) return true;
        const selection = doc.getSelection();
        if (!selection || selection.isCollapsed) return false;
        for (let i = 0; i < selection.rangeCount; i++) {
            if (selection.getRangeAt(i).intersectsNode(text)) return true;
        }
        return false;
    };
    const refresh = (event?: Event) => {
        if (session.manual) return detach();
        if (event?.type === 'pointerenter') hovered = true;
        if (event?.type === 'pointerleave') hovered = false;
        if (paused()) return stop();
        if (timer !== undefined) return;
        const delay = session.remaining ?? duration;
        deadline = view.performance.now() + delay;
        timer = view.setTimeout(() => {
            // Событие изменения выделения может ещё стоять в очереди браузера.
            stop();
            if (!paused()) advanceNotification(entry, 'expire');
        }, Math.ceil(delay));
    };

    session.refreshClock = refresh;
    for (const name of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) notice.addEventListener(name, refresh, { signal });
    doc.addEventListener('visibilitychange', refresh, { signal });
    doc.addEventListener('selectionchange', refresh, { signal });
    refresh();
    return detach;
}
