import { Button } from '@kalex/dsh-core';
import { useSyncExternalStore } from 'react';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
import type { WorkspaceItemsSource } from '../../../models/WorkspaceManagerClientContext.ts';
import { getWorkspaceDisplayTitle } from '../services/workspaceLabels.ts';
import styles from '../WorkspaceManager.module.scss';

interface WorkspaceEditorListProps {
    readonly workspaceItems: WorkspaceItemsSource;
    readonly openEdit: (workspaceId: string) => void;
    readonly t: Translate;
}

export function WorkspaceEditorList({ workspaceItems, openEdit, t }: WorkspaceEditorListProps) {
    const workspaces = useSyncExternalStore(workspaceItems.subscribe, workspaceItems.getSnapshot);
    return (
        <div className={styles.workspaceEditors} data-testid={TestId.WorkspaceManager.WorkspaceList}>
            <h3>{t('workspaceEditors')}</h3>
            {workspaces.map(workspace => (
                <div className={styles.setting} key={workspace.workspaceId}>
                    <span>{getWorkspaceDisplayTitle(workspace)}</span>
                    <Button variant="secondary" onClick={() => openEdit(workspace.workspaceId)}>
                        {t('edit')}
                    </Button>
                </div>
            ))}
        </div>
    );
}
