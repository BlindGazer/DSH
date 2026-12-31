import type { ReactNode } from 'react';

import { TestId } from '../../constants/testId.ts';
import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';
import { Tooltip } from '../Tooltip/Tooltip.tsx';
import type { TooltipSide } from '../Tooltip/tooltip-placement.ts';

/**
 * Свойства компактной иконочной кнопки IconButton.
 */
export interface IconButtonProps {
    readonly children: ReactNode;
    readonly size?: 'small' | 'standard';
    readonly variant?: 'neutral' | 'danger';
    readonly tooltip?: string;
    readonly label?: string;
    readonly keepTooltipOnClick?: boolean;
    readonly anchorTooltip?: boolean;
    readonly tooltipSide?: TooltipSide;
    readonly onClick?: () => void;
    readonly disabled?: boolean;
    readonly className?: string;
}

/**
 * Квадратная кнопка с иконкой. Без варианта сохраняет рамку и фон обычных элементов управления DSH.
 */
export function IconButton({
    children,
    size = 'standard',
    variant,
    tooltip,
    label,
    keepTooltipOnClick = false,
    anchorTooltip = false,
    tooltipSide = 'top',
    onClick,
    disabled = false,
    className
}: IconButtonProps) {
    const button = (
        <button
            type="button"
            data-testid={TestId.Common.IconButton}
            aria-label={label ?? tooltip}
            disabled={disabled}
            onClick={onClick}
            className={cx(
                styles['dsh-icon-btn'],
                size === 'small' && styles['dsh-icon-btn-sm'],
                variant !== undefined && styles['dsh-icon-btn-flat'],
                variant === 'danger' && styles['dsh-icon-btn-danger'],
                className
            )}>
            {children}
        </button>
    );
    return tooltip ? (
        <Tooltip
            content={tooltip}
            triggerElement="span"
            side={tooltipSide}
            portal={anchorTooltip ? 'anchor' : true}
            keepOpenOnClick={keepTooltipOnClick}>
            {button}
        </Tooltip>
    ) : (
        button
    );
}
