import { useLayoutEffect, useRef } from 'react';

// После блокировки или замены кнопки фокус может оказаться на странице под окном.
export function useWorkspaceDialogFocus(pending: boolean, failed = false) {
    const form = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const root = form.current;
        const dialog = root?.closest<HTMLElement>('[role="dialog"]');
        if (!root || !dialog) return;
        const doc = root.ownerDocument;
        if (doc.activeElement !== doc.body && !dialog.contains(doc.activeElement)) return;
        if (!pending && failed) root.querySelector<HTMLElement>('[role="alert"]')?.focus();
        else if (doc.activeElement === doc.body || doc.activeElement?.matches(':disabled')) dialog.focus({ preventScroll: true });
    }, [pending, failed]);
    return form;
}
