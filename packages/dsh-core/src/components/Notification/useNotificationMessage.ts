import { useCallback, useEffect, useRef, useState } from 'react';
import { trackNotificationTime } from './notificationClock.ts';
import { finishCopy, type NotificationSession, notificationSession } from './notificationQueue.ts';

function writeClipboard(text: string) {
    return navigator.clipboard.writeText(text);
}

export function useNotificationMessage(key: string, id: number | undefined, writeText = writeClipboard) {
    const active = useRef<{ element: HTMLElement; session: NotificationSession } | null>(null);
    const [feedback, setFeedback] = useState<{ key: string; status: 'copied' | 'selected' }>();
    if (feedback && feedback.key !== key) setFeedback(undefined);
    useEffect(() => {
        if (!feedback) return;
        const timer = setTimeout(() => setFeedback(undefined), 2000);
        return () => clearTimeout(timer);
    }, [feedback]);

    // Только смонтированный текст этой записи может получить результат, в том числе после смены языка.
    const textRef = useCallback(
        (element: HTMLElement | null) => {
            if (!element) return;
            const current = id === undefined ? undefined : notificationSession(element.ownerDocument, id);
            const session: NotificationSession = current?.session ?? {};
            const detach = current && trackNotificationTime(element, current.entry, session);
            const complete = (copiedText: string | null) => {
                finishCopy(session, copiedText);
                if (copiedText !== null) {
                    if (element.textContent === copiedText) setFeedback({ key, status: 'copied' });
                    return;
                }
                element.ownerDocument.getSelection()?.selectAllChildren(element);
                setFeedback({ key, status: 'selected' });
            };
            session.complete = complete;
            active.current = { element, session };
            return () => {
                detach?.();
                if (session.complete === complete) {
                    // Пока запись в хвосте очереди, отказ всё ещё меняет срок, но не должен удерживать DOM или React.
                    if (session.pending) session.complete = finishCopy.bind(null, session);
                    else delete session.complete;
                }
                active.current = null;
            };
        },
        [id, key]
    );
    const copy = async (): Promise<void> => {
        if (!active.current || active.current.session.pending) return;
        const { session, element } = active.current;
        const text = element.textContent;
        session.pending = true;
        session.refreshClock?.();
        let result: string | null = text;
        try {
            await writeText(text);
        } catch {
            // В обратном направлении старый владелец умеет только выделить текст. Сохраняем отказ до передачи ему результата.
            session.manual = true;
            result = null;
        }
        session.pending = false;
        session.complete?.(result);
    };
    return { copy, textRef, status: feedback?.status };
}
