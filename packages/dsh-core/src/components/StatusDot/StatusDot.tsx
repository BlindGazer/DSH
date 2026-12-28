import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';
import { Tooltip } from '../Tooltip/Tooltip.tsx';

export interface StatusDotProps {
    readonly title?: string;
    readonly className?: string;
}

export function StatusDot({ title, className }: StatusDotProps) {
    const classes = cx(styles['dsh-status-dot'], className);
    if (!title) return <span className={classes} />;
    return (
        <Tooltip content={title} side="top">
            <span className={classes} role="img" aria-label={title} />
        </Tooltip>
    );
}
