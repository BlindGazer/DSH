import { SwitchControl } from '@kalex/dsh-core';
import styles from '../WorkspaceManager.module.scss';

export interface SettingRowProps {
    readonly id: string;
    readonly label: string;
    readonly note: string;
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onChange: (checked: boolean) => void;
}

export function SettingRow({ id, label, note, checked, disabled, onChange }: SettingRowProps) {
    const labelId = `workspace-manager-${id}`;
    return (
        <div className={styles.setting}>
            <div>
                <span id={labelId}>{label}</span>
                <p>{note}</p>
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
