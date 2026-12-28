import { type FocusEvent, useLayoutEffect, useRef } from 'react';
import { revealFocusedButton } from '../../utils/revealFocusedButton.ts';

// После запроса разблокируется прежняя кнопка или вместо повтора появляется первый переключатель.
export function useWorkspaceSettingsFocus(waiting: boolean) {
    const section = useRef<HTMLElement>(null);
    const previous = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        const root = section.current;
        const button = previous.current;
        if (waiting || !button || !root) return;
        const target = root.contains(button) ? button : root.querySelector<HTMLButtonElement>('button:enabled');
        const doc = root.ownerDocument;
        if (!target) return;
        if (doc.activeElement === doc.body) target.focus();
        if (doc.activeElement !== target) return;
        const frame = requestAnimationFrame(() => {
            if (doc.activeElement === target) revealFocusedButton(target);
        });
        return () => cancelAnimationFrame(frame);
    }, [waiting]);

    function onFocusCapture(event: FocusEvent<HTMLElement>) {
        if (!(event.target instanceof HTMLButtonElement) || !event.currentTarget.contains(event.target)) return;
        previous.current = event.target;
        revealFocusedButton(event.target);
    }
    return { ref: section, onFocusCapture };
}
