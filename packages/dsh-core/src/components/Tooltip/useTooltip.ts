import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pointerModality } from './input-modality.ts';
import { placeTooltip, type TooltipPlacement, type TooltipSide } from './tooltip-placement.ts';

export function useTooltip(
    triggerMode: 'hover' | 'click',
    delayMs: number,
    side: TooltipSide | undefined,
    align: 'center' | 'end',
    keepOpenOnClick = false
) {
    const anchor = useRef<HTMLSpanElement>(null);
    const bubble = useRef<HTMLSpanElement>(null);
    const [portalTarget, setPortalTarget] = useState<Element>();
    const [positioned, setPositioned] = useState<TooltipPlacement>();
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const cancel = (): void => {
        if (timer.current !== undefined) clearTimeout(timer.current);
        timer.current = undefined;
    };
    const show = (): void => {
        if (anchor.current) setPortalTarget(anchor.current.closest('[data-theme]:not(html)') ?? document.body);
    };
    const hide = (): void => {
        cancel();
        setPortalTarget(undefined);
        setPositioned(undefined);
    };
    const delayedShow = (): void => {
        cancel();
        if (delayMs <= 0) show();
        else timer.current = setTimeout(show, delayMs);
    };
    useEffect(() => {
        const timerRef = timer;
        return () => {
            if (timerRef.current !== undefined) clearTimeout(timerRef.current);
        };
    }, []);
    useLayoutEffect(() => {
        const element = anchor.current;
        const panel = bubble.current;
        if (!portalTarget || !element || !panel) return;
        const update = (): void => {
            const { width, height } = panel.getBoundingClientRect();
            if (!width) return;
            // Одна строка занимает 20 px плюс два поля по 8 px. Длинная подсказка не должна закрывать соседние кнопки ряда.
            setPositioned(
                placeTooltip({
                    anchor: element.getBoundingClientRect(),
                    width,
                    height,
                    viewportWidth: window.innerWidth,
                    viewportHeight: window.innerHeight,
                    side: side ?? (height > 36 ? 'top' : 'right'),
                    align,
                    gap: 8
                })
            );
        };
        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
        observer?.observe(panel);
        observer?.observe(element);
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, { capture: true, passive: true });
        update();
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', update);
            window.removeEventListener('scroll', update, true);
        };
    }, [portalTarget, side, align]);
    const triggerProps = {
        onPointerEnter: (event: PointerEvent) => {
            if (triggerMode === 'hover' && event.pointerType !== 'touch') delayedShow();
        },
        onPointerLeave: () => {
            if (triggerMode === 'hover') hide();
        },
        onFocus: () => {
            if (triggerMode === 'hover' && !pointerModality()) delayedShow();
        },
        onBlur: hide,
        onClick: (triggerMode === 'click' ? !portalTarget : keepOpenOnClick) ? show : hide
    };
    return { anchor, bubble, portalTarget, positioned, triggerProps };
}
