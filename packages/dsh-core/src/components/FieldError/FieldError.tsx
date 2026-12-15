import styles from '../../theme/coreStyles.module.scss';

interface FieldErrorProps {
    readonly error: string | undefined;
}

export function FieldError({ error }: FieldErrorProps) {
    return error ? <span className={styles['dsh-field-error']}>{error}</span> : null;
}
