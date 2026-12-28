import { useLayoutEffect, useRef } from 'react';
import { attachDialog } from '../Notification/notificationQueue.ts';
import type { ModalProps } from './Modal.tsx';

function tabStops(root: HTMLElement): HTMLElement[] {
    const elements = root.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]');
    // В группе браузер обходит по Tab только отмеченный переключатель.
    const selected = new Set(Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked[name]'), radio => radio.name));
    return Array.from(elements).filter(
        element =>
            element.tabIndex >= 0 &&
            !element.matches(':disabled, [type="hidden"]') &&
            !(element instanceof HTMLInputElement && element.type === 'radio' && !element.checked && selected.has(element.name)) &&
            !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
            element.checkVisibility?.() !== false
    );
}

function trapTab(event: KeyboardEvent, card: HTMLElement, dock: HTMLElement): void {
    const focus = card.ownerDocument.activeElement;
    const inDock = dock.contains(focus);
    const inside = inDock || card.contains(focus);
    const current = tabStops(inDock ? dock : card);
    const boundary = event.shiftKey ? current[0] : current.at(-1);
    // Браузер может фокусировать прокручиваемый текст без tabindex. До края области оставляем ему обычный обход.
    const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    if (inside && focus && boundary && (focus.compareDocumentPosition(boundary) & direction) !== 0) return;

    event.preventDefault();
    const other = tabStops(inDock ? card : dock);
    const order = !inside ? [...current, ...other] : other.length ? other : current;
    const next = event.shiftKey ? order.at(-1) : order[0];
    (next ?? card).focus();
}

export function useModalFocus(open: boolean, initialFocus: ModalProps['initialFocus'], onClose: () => void, closeDisabled: boolean) {
    const cardRef = useRef<HTMLDivElement>(null);
    const dockRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    useLayoutEffect(() => {
        closeRef.current = () => {
            if (!closeDisabled) onClose();
        };
    }, [onClose, closeDisabled]);

    useLayoutEffect(() => {
        const card = cardRef.current;
        const dock = dockRef.current;
        if (!open || !card || !dock) return;
        const doc = card.ownerDocument;
        const dialog = attachDialog(card, dock);
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.defaultPrevented || !dialog.isActive()) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeRef.current();
            } else if (event.key === 'Tab') trapTab(event, card, dock);
        };
        // Подсказка первой кнопки не должна перекрывать асинхронно загруженное содержимое.
        const target = initialFocus === 'dialog' ? card : (tabStops(card)[0] ?? card);
        target.focus();
        doc.addEventListener('keydown', onKeyDown);
        return () => {
            doc.removeEventListener('keydown', onKeyDown);
            dialog.detach();
        };
    }, [open, initialFocus]);
    return { cardRef, dockRef };
}
