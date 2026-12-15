import { type CSSProperties, useCallback, useLayoutEffect, useRef, useState } from 'react';
import styles from '../../theme/coreStyles.module.scss';

const margin = 12;
const gap = 4;
const heightLimit = 220;

function menuWidth(rect: DOMRect): number {
    return Math.min(rect.width, Math.max(0, window.innerWidth - margin * 2));
}

export function useSelectMenu() {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const [target, setTarget] = useState<Element>();
    const [placement, setPlacement] = useState<CSSProperties>();
    const show = () => {
        const trigger = triggerRef.current;
        if (!trigger) return;
        setPlacement({ width: menuWidth(trigger.getBoundingClientRect()) });
        setTarget(trigger.closest(`.${styles['dsh-modal-backdrop']}, [data-theme]:not(html)`) ?? document.body);
    };
    const close = useCallback(() => setTarget(undefined), []);

    useLayoutEffect(() => {
        const trigger = triggerRef.current;
        const menu = menuRef.current;
        if (!target || !trigger || !menu) return;
        // Верхний слой браузера не обрезается даже при transform или contain на корне темы.
        if (menu.showPopover && !menu.matches(':popover-open')) menu.showPopover();
        const update = (): void => {
            const rect = trigger.getBoundingClientRect();
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;
            if (!trigger.isConnected || rect.bottom < 0 || rect.top >= viewportHeight || rect.right < 0 || rect.left >= viewportWidth) {
                setTarget(undefined);
                return;
            }
            const width = menuWidth(rect);
            const left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin));
            const above = rect.top - gap - margin;
            const below = viewportHeight - rect.bottom - gap - margin;
            const height = Math.min(heightLimit, menu.scrollHeight + menu.offsetHeight - menu.clientHeight);
            const up = height > below && above > below;
            const maxHeight = Math.max(0, Math.min(heightLimit, up ? above : below));
            setPlacement({ left, width, maxHeight, ...(up ? { bottom: viewportHeight - rect.top + gap } : { top: rect.bottom + gap }) });
        };
        const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
        resize?.observe(trigger);
        resize?.observe(menu);
        const visibility =
            typeof IntersectionObserver === 'undefined'
                ? undefined
                : new IntersectionObserver(entries => {
                      if (!entries[0]?.isIntersecting) setTarget(undefined);
                  });
        visibility?.observe(trigger);
        const scroll = (event: Event) => {
            if (event.target !== menu) update();
        };
        window.addEventListener('resize', update);
        window.addEventListener('scroll', scroll, { capture: true, passive: true });
        update();
        return () => {
            resize?.disconnect();
            visibility?.disconnect();
            window.removeEventListener('resize', update);
            window.removeEventListener('scroll', scroll, true);
        };
    }, [target]);
    return { triggerRef, menuRef, target, placement, show, close };
}
