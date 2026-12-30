import { SwitchControl } from '@kalex/dsh-core';
import styles from '../WorkspaceManager.module.scss';

export interface SettingRowProps {
    readonly error: string | undefined;
    readonly label: string;
    readonly note: string;
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onChange: (checked: boolean) => void;
}

export function SettingRow({ error, label, note, checked, disabled, onChange }: SettingRowProps) {
    return (
        <div className={styles.setting} data-invalid={Boolean(error)}>
            <div>
                <span>{label}</span>
                <p>{note}</p>
                {error ? <div className={styles.error}>{error}</div> : null}
            </div>
            <SwitchControl
                aria-label={label}
                className={styles.switchControl ?? ''}
                checked={checked}
                onChange={onChange}
                disabled={disabled}
            />
        </div>
    );
}
