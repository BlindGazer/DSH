import { TestId } from '../../constants/testId.ts';
import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';

/**
 * Свойства переключателя SwitchControl.
 */
export interface SwitchControlProps {
    readonly id?: string;
    readonly checked: boolean;
    readonly onChange: (nextChecked: boolean) => void;
    readonly disabled?: boolean;
    readonly 'aria-label'?: string;
    readonly className?: string;
}

/**
 * Переключатель состояния (вкл/выкл) в стиле оболочки DSH.
 */
export function SwitchControl({ id, checked, onChange, disabled = false, className, 'aria-label': label }: SwitchControlProps) {
    return (
        <button
            id={id}
            type="button"
            {...(label ? { role: 'switch', 'aria-label': label, 'aria-checked': checked } : {})}
            data-testid={TestId.Common.Switch}
            data-checked={checked}
            disabled={disabled}
            className={cx(styles['dsh-switch'], className)}
            onClick={() => {
                if (!disabled) {
                    onChange(!checked);
                }
            }}>
            <span />
        </button>
    );
}
