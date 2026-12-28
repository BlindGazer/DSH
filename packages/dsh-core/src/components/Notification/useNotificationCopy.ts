import { useRef, useState } from 'react';

export function useNotificationCopy(text: string, key: string) {
    const textRef = useRef<HTMLDivElement>(null);
    const [feedback, setFeedback] = useState<{ key: string; status: 'copied' | 'selected' }>();
    if (feedback && feedback.key !== key) setFeedback(undefined);

    const copy = async (): Promise<void> => {
        const element = textRef.current;
        if (!element) return;
        try {
            await navigator.clipboard.writeText(text);
            if (textRef.current === element) setFeedback({ key, status: 'copied' });
        } catch {
            // Пока браузер спрашивал разрешение, пользователь мог переключить или закрыть карточку.
            if (textRef.current !== element) return;
            const range = element.ownerDocument.createRange();
            range.selectNodeContents(element);
            const selection = element.ownerDocument.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
            setFeedback({ key, status: 'selected' });
        }
    };
    return { copy, textRef, status: feedback?.status };
}
