import { type FocusEvent, useLayoutEffect, useRef } from 'react';

// После запроса разблокируется прежняя кнопка или вместо повтора появляется первый переключатель.
export function useWorkspaceSettingsFocus(waiting: boolean) {
    const section = useRef<HTMLElement>(null);
    const previous = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        const root = section.current;
        const button = previous.current;
        if (waiting || !button || !root) return;
        const invalid = root.querySelector<HTMLButtonElement>('[data-invalid="true"] button:enabled');
        const target = invalid ?? (root.contains(button) ? button : root.querySelector<HTMLButtonElement>('button:enabled'));
        const doc = root.ownerDocument;
        if (doc.activeElement === doc.body || doc.activeElement === button) target?.focus();
    }, [waiting]);

    function onFocusCapture(event: FocusEvent<HTMLElement>) {
        if (!(event.target instanceof HTMLButtonElement) || !event.currentTarget.contains(event.target)) return;
        previous.current = event.target;
    }
    return { ref: section, onFocusCapture };
}
