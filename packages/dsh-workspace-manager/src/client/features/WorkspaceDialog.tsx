import { cx, Modal } from '@kalex/dsh-core';
import type { ComponentProps } from 'react';
import styles from './WorkspaceDialog.module.scss';

interface WorkspaceDialogProps
    extends Pick<ComponentProps<typeof Modal>, 'open' | 'onClose' | 'closeDisabled' | 'closeLabel' | 'footer' | 'children'> {
    readonly title: string;
    readonly cardClassName?: string | undefined;
}

export function WorkspaceDialog({ title, cardClassName, ...props }: WorkspaceDialogProps) {
    return (
        <Modal
            {...props}
            initialFocus="dialog"
            aria-label={title}
            title={title}
            cardClassName={cx(styles.dialog, cardClassName)}
            headerClassName={styles.header}
            bodyClassName={styles.body}
            footerClassName={styles.actions}
        />
    );
}
