import { Button } from '@kalex/dsh-core';
import type { Translate } from '../../../../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { TestId } from '../../../../shared/constants/testId.ts';
import type { UseWorkspaceSnapshot } from '../../../models/WorkspaceManagerClientContext.ts';
import { getWorkspaceDisplayTitle } from '../services/workspaceLabels.ts';
import styles from '../WorkspaceManager.module.scss';

interface WorkspaceEditorListProps {
    readonly useWorkspaces: UseWorkspaceSnapshot;
    readonly openEdit: (workspaceId: string) => void;
    readonly t: Translate;
}

export function WorkspaceEditorList({ useWorkspaces, openEdit, t }: WorkspaceEditorListProps) {
    // oxlint-disable-next-line react/rules-of-hooks -- Хук приходит из стабильного слота DSH.
    const workspaces = useWorkspaces(snapshot => snapshot.items);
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
