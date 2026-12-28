import { useCallback, useState } from 'react';

/** Отдельная остановка Tab нужна для Page Up/Down, только если строки не помещаются целиком. */
export function useRouteListFocus() {
    const [scrolls, setScrolls] = useState(false);
    const ref = useCallback((list: HTMLDivElement | null) => {
        if (!list) return;
        const measure = () => setScrolls(list.scrollHeight > list.clientHeight);
        measure();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(measure);
        observer.observe(list);
        // После поиска или перевода высота строк может измениться при неизменном размере окна списка.
        if (list.firstElementChild) observer.observe(list.firstElementChild);
        return () => observer.disconnect();
    }, []);
    return { ref, tabIndex: scrolls ? 0 : undefined };
}
