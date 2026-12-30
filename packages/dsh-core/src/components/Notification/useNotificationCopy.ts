import { useCallback, useEffect, useRef, useState } from 'react';
import { type CopySession, notificationCopySession } from './notificationQueue.ts';

function writeClipboard(text: string) {
    return navigator.clipboard.writeText(text);
}

export function useNotificationCopy(key: string, id: number | undefined, writeText = writeClipboard) {
    const active = useRef<{ element: HTMLElement; session: CopySession } | null>(null);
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
            const session: CopySession = id === undefined ? {} : (notificationCopySession(element.ownerDocument, id) ?? {});
            const complete = (copiedText: string | null) => {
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
                if (session.complete === complete) delete session.complete;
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
        let result: string | null = text;
        try {
            await writeText(text);
        } catch {
            result = null;
        }
        session.pending = false;
        session.complete?.(result);
    };
    return { copy, textRef, status: feedback?.status };
}
