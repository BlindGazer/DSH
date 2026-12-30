import { useLayoutEffect, useRef } from 'react';

// При загрузке кнопка повтора исчезает, а во время записи браузер снимает фокус с кнопки сохранения.
export function useSettingsFocus(waiting: boolean) {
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
    }, [waiting]);
    function remember(action: 'save' | 'retry') {
        next.current = action;
    }
    return { section, remember };
}
