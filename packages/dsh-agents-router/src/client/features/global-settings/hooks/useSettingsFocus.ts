import { useCallback, useLayoutEffect, useRef } from 'react';

export const settingsFormId = 'agents-router-global-settings';

// Пока запрос не завершён, фокус остаётся на секции. Скрытая страница передаёт редактор окну.
export function focusSettings(section: HTMLElement): boolean {
    if (section.closest('[hidden], [inert]') || section.checkVisibility?.() === false) return false;
    const target = section.querySelector<HTMLButtonElement>('button:enabled') ?? section;
    target.focus({ preventScroll: true });
    if (section.ownerDocument.activeElement !== target) return false;
    target.scrollIntoView?.({ block: 'center' });
    return true;
}

// При загрузке кнопка повтора исчезает, а во время записи браузер снимает фокус с кнопки сохранения.
export function useSettingsFocus(waiting: boolean, view: 'settings' | 'retry' | 'panel' = 'settings') {
    const section = useRef<HTMLElement>(null);
    const next = useRef<'save' | 'retry' | null>(null);
    // Опрос тоже может убрать кнопку повтора. Не перемещаем фокус, если пользователь ушёл с неё.
    const retryRef = useCallback((node: HTMLDivElement | null) => {
        if (!node) return;
        return () => {
            if (node.contains(node.ownerDocument.activeElement)) next.current = 'retry';
        };
    }, []);
    useLayoutEffect(() => {
        const root = section.current;
        if (waiting || !root) return;
        const doc = root.ownerDocument;
        const saved = view === 'settings' && next.current === 'save';
        const restore = next.current && doc.activeElement === doc.body;
        next.current = null;
        if (doc.activeElement === root) focusSettings(root);
        else if (restore) root.querySelector<HTMLButtonElement>(saved ? 'button[type=submit]' : 'button:enabled')?.focus();
    }, [waiting, view]);
    function remember(action: 'save' | 'retry') {
        next.current = action;
    }
    return { section, remember, retryRef };
}
