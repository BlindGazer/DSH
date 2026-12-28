import { type FocusEvent, useLayoutEffect, useRef } from 'react';

// На странице уведомление может закрыть поле, которое браузер считает видимым. В окне для него выделено место.
function revealField(target: HTMLElement) {
    const { left, top, width, height } = target.getBoundingClientRect();
    const covered = [0.25, 0.75].some(
        fraction => !target.contains(target.ownerDocument.elementFromPoint?.(left + width / 2, top + height * fraction))
    );
    if (covered) target.scrollIntoView?.({ block: 'center', inline: 'nearest' });
}

function onFocusCapture(event: FocusEvent<HTMLElement>) {
    if (event.target instanceof HTMLButtonElement && event.currentTarget.contains(event.target)) revealField(event.target);
}

// При загрузке кнопка повтора исчезает, а во время записи браузер снимает фокус с кнопки сохранения.
export function useSettingsFocus(waiting: boolean, onPage: boolean) {
    const section = useRef<HTMLElement>(null);
    const next = useRef<'save' | 'retry' | null>(null);
    useLayoutEffect(() => {
        const root = section.current;
        if (waiting || !root || !next.current) return;
        const saved = next.current === 'save';
        const target = root.querySelector<HTMLButtonElement>(saved ? 'button[type=submit]' : 'button:enabled');
        next.current = null;
        const doc = root.ownerDocument;
        if (doc.activeElement === doc.body) target?.focus();
        // При быстром ответе кнопка может не терять фокус до появления сообщения.
        if (!onPage || !saved || !target || doc.activeElement !== target) return;
        const frame = requestAnimationFrame(() => {
            if (doc.activeElement === target) revealField(target);
        });
        return () => cancelAnimationFrame(frame);
    }, [waiting, onPage]);
    function remember(action: 'save' | 'retry') {
        next.current = action;
    }
    return { section, remember, onFocusCapture: onPage ? onFocusCapture : undefined };
}
