import { useLayoutEffect, useRef } from 'react';

export function useLoggerFocus(pending: boolean) {
    const sectionRef = useRef<HTMLElement>(null);
    const restoreFocusRef = useRef<'save' | 'reload' | undefined>(undefined);
    useLayoutEffect(() => {
        const section = sectionRef.current;
        const view = section?.ownerDocument.defaultView;
        if (!pending || !restoreFocusRef.current || !section || !view) return;
        // После подтверждения окно закрывается над полем пути, а ход записи виден только внизу формы.
        const frame = view.requestAnimationFrame(() => {
            const doc = section.ownerDocument;
            const active = doc.activeElement;
            if (active && active !== doc.body && !section.contains(active)) return;
            const progress = section.querySelector<HTMLElement>('[role="status"][tabindex="-1"]');
            progress?.focus();
            progress?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        });
        return () => view.cancelAnimationFrame(frame);
    }, [pending]);
    useLayoutEffect(() => {
        const section = sectionRef.current;
        if (pending || !restoreFocusRef.current || !section) return;
        const action = restoreFocusRef.current;
        restoreFocusRef.current = undefined;
        // При быстром ответе браузер ещё не успел снять фокус с заблокированной кнопки.
        const doc = section.ownerDocument;
        const active = doc.activeElement;
        if (!active || active === doc.body || (section.contains(active) && active.matches(':disabled, [role="status"]'))) {
            const retry = action === 'save' ? section.querySelector<HTMLButtonElement>('footer button[type="submit"]:enabled') : null;
            (retry ?? section.querySelector<HTMLButtonElement>('footer button:enabled') ?? section.querySelector('button'))?.focus();
        }
        // При отказе фокус может остаться на сохранении. Учитываем новый отступ и без повторного Tab.
        const focused = doc.activeElement;
        const view = doc.defaultView;
        if (!view || !focused || !section.contains(focused) || !focused.closest('footer')) return;
        const frame = view.requestAnimationFrame(() => {
            if (doc.activeElement === focused) focused.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        });
        return () => view.cancelAnimationFrame(frame);
    });
    return { sectionRef, restoreFocusRef };
}
