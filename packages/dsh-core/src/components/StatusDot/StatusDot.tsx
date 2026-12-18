import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';

export interface StatusDotProps {
    readonly title?: string;
    readonly className?: string;
}

export function StatusDot({ title, className }: StatusDotProps) {
    return <span className={cx(styles['dsh-status-dot'], className)} title={title} />;
}
