import { Button, Checkbox, Tooltip } from '@kalex/dsh-core';
import type { Dispatch, SetStateAction } from 'react';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
import type { ClientLinkedDirectory } from '../services/addirApi.ts';
import { getPathBasename } from '../services/workspaceLabels.ts';
import styles from '../WorkspaceManager.module.scss';

interface DirectoryRowProps {
    readonly directory: ClientLinkedDirectory;
    readonly index: number;
    readonly busy: boolean;
    readonly setDirectories: Dispatch<SetStateAction<ClientLinkedDirectory[]>>;
    readonly t: Translate;
}

export function DirectoryRow({ directory, index, busy, setDirectories, t }: DirectoryRowProps) {
    return (
        <div className={styles.folder} data-testid={TestId.WorkspaceManager.DirectoryRow}>
            <div className={styles.folderInfo}>
                <span className={styles.folderName}>{directory.alias || getPathBasename(directory.path)}</span>
                <Tooltip content={directory.path} triggerElement="span">
                    <span className={styles.folderPath}>{directory.path}</span>
                </Tooltip>
            </div>
            <div className={styles.folderActions}>
                <div className={styles.check}>
                    <Checkbox
                        checked={directory.readOnly}
                        disabled={busy}
                        onChange={checked =>
                            setDirectories(rows => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, readOnly: checked } : row)))
                        }
                    />
                    {t('readOnly')}
                </div>
                <Button
                    tooltip={t('remove')}
                    disabled={busy}
                    onClick={() => setDirectories(rows => rows.filter((_, rowIndex) => rowIndex !== index))}>
                    {t('remove')}
                </Button>
            </div>
        </div>
    );
}
