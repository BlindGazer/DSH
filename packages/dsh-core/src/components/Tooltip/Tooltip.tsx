import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';
import type { TooltipSide } from './tooltip-placement.ts';
import { useTooltip } from './useTooltip.ts';

export interface TooltipProps {
    readonly children: ReactNode;
    readonly content: ReactNode;
    readonly triggerMode?: 'hover' | 'click';
    readonly keepOpenOnClick?: boolean;
    /** Проверяем обрезание текста у активного элемента, без наблюдения за всеми строками списка. */
    readonly canShow?: () => boolean;
    readonly delayMs?: number;
    readonly className?: string;
    readonly triggerClassName?: string;
    readonly contentClassName?: string;
    readonly triggerElement?: 'span' | 'div';
    readonly side?: TooltipSide;
    readonly align?: 'center' | 'end';
    /** anchor: внутри триггера без измерений, для неподвижной панели у правого края окна. */
    readonly portal?: boolean | 'body' | 'anchor';
    readonly 'data-testid'?: string;
}

export function Tooltip({
    children,
    content,
    triggerMode = 'hover',
    keepOpenOnClick = false,
    canShow,
    delayMs = 0,
    className,
    triggerClassName,
    contentClassName,
    triggerElement,
    side,
    align = 'center',
    portal = true,
    'data-testid': testId
}: TooltipProps) {
    const anchored = portal === 'anchor';
    const { anchor, bubble, portalTarget, positioned, triggerProps } = useTooltip(
        triggerMode,
        delayMs,
        side,
        align,
        keepOpenOnClick,
        anchored,
        canShow
    );
    const trigger =
        triggerElement === 'span' || triggerMode === 'click' ? (
            <span {...triggerProps}>{children}</span>
        ) : (
            <button type="button" className={cx(styles['dsh-tooltip-trigger'], triggerClassName)} {...triggerProps}>
                {children}
            </button>
        );
    const panel = anchored ? (
        portalTarget && <span className={cx(styles['dsh-tooltip-content'], contentClassName)}>{content}</span>
    ) : portalTarget ? (
        <span
            ref={bubble}
            className={cx(styles['dsh-tooltip-content'], portal === 'body' ? 'dsh-core-root' : undefined, contentClassName)}
            data-theme={portal === 'body' ? (portalTarget.getAttribute('data-theme') ?? undefined) : undefined}
            // Положение портала известно только после измерения перенесенного текста.
            style={positioned ? { left: positioned.left, top: positioned.top } : { left: 0, top: 0, visibility: 'hidden' }}>
            {content}
        </span>
    ) : undefined;
    return (
        <span ref={anchor} className={cx(styles['dsh-tooltip'], className)} data-testid={testId} data-anchored={anchored || undefined}>
            {trigger}
            {portal && !anchored && portalTarget ? createPortal(panel, portal === 'body' ? document.body : portalTarget) : panel}
        </span>
    );
}
