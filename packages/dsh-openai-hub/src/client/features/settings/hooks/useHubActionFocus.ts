import { useLayoutEffect, useRef } from 'react';

// После запроса кнопка может снова стать доступной или смениться полем следующего шага.
export function useHubActionFocus(busy: boolean) {
    const previous = useRef<HTMLElement>(null);
    const dialog = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        const root = dialog.current;
        const button = previous.current;
        if (!button) return;
        if (busy) {
            // При блокировке активной кнопки браузер иначе переводит фокус из окна на body.
            if (button.matches(':disabled') && button.ownerDocument.activeElement === button) root?.focus({ preventScroll: true });
            return;
        }
        previous.current = null;
        dialog.current = null;
        const doc = button.ownerDocument;
        if (!root) {
            if (button.isConnected && doc.activeElement === doc.body) button.focus();
            return;
        }
        if (!root.isConnected || (doc.activeElement !== doc.body && doc.activeElement !== button && doc.activeElement !== root)) return;
        const field = root.querySelector<HTMLInputElement>('input[data-invalid="true"]:enabled');
        const nextStep = root.querySelector<HTMLElement>('a[href], [data-login-actions] button:last-child:enabled');
        const target = field ?? (root.contains(button) && !button.matches(':disabled') ? button : (nextStep ?? root));
        target.focus();
    }, [busy]);
    return () => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) return;
        previous.current = active;
        dialog.current = active.closest('[role="dialog"]');
    };
}
