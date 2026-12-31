import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';

export interface RadioCardGroupProps<T extends string> {
    readonly name: string;
    readonly label: string;
    readonly value: T;
    readonly options: readonly {
        readonly value: T;
        readonly label: string;
        readonly description: string;
        readonly shortDescription?: string;
    }[];
    readonly onChange: (value: T) => void;
    readonly disabled?: boolean;
    readonly layout?: 'cards' | 'vertical';
    readonly className?: string;
}

export function RadioCardGroup<T extends string>({
    name,
    label,
    value,
    options,
    onChange,
    disabled = false,
    layout,
    className
}: RadioCardGroupProps<T>) {
    return (
        <fieldset className={cx(styles['dsh-radio-card-group'], className)} disabled={disabled} data-layout={layout}>
            <legend className={styles['dsh-radio-card-legend']}>{label}</legend>
            <div className={styles['dsh-radio-card-options']}>
                {options.map(option => (
                    <label key={option.value} className={styles['dsh-radio-card']}>
                        <input
                            type="radio"
                            name={name}
                            value={option.value}
                            checked={value === option.value}
                            onChange={() => onChange(option.value)}
                        />
                        <span className={styles['dsh-radio-card-content']}>
                            <span className={styles['dsh-radio-card-title']}>{option.label}</span>
                            <span className={styles['dsh-radio-card-description']} id={`${name}-${option.value}-description`}>
                                {layout === 'vertical' && option.shortDescription ? (
                                    <>
                                        <span className={styles['dsh-radio-card-full']}>{option.description}</span>
                                        <span className={styles['dsh-radio-card-short']}>{option.shortDescription}</span>
                                    </>
                                ) : (
                                    option.description
                                )}
                            </span>
                        </span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}
