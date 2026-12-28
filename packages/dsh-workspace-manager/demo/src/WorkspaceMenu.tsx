import { type DshLocaleCode, IconButton, Tooltip, TrashIcon } from '@kalex/dsh-core';
import { PermissionsMenuIcon } from '../../src/client/features/manage-workspaces/components/PermissionsMenuIcon.tsx';
import { VscodeMenuIcon } from '../../src/client/features/vscode/VscodeMenuIcon.tsx';
import { WorkspaceFolderIcon } from '../../src/client/features/WorkspaceFolderIcon.tsx';
import { revealFocusedButton } from '../../src/client/utils/revealFocusedButton.ts';
import { demoLabels, type NativeCommand } from './constants/localizations/demo.ts';
import type { useWorkspaceDemo } from './hooks/useWorkspaceDemo.ts';
import styles from './WorkspaceDemo.module.scss';

interface WorkspaceMenuProps {
    readonly locale: DshLocaleCode;
    readonly demo: ReturnType<typeof useWorkspaceDemo>;
}

export function WorkspaceMenu({ demo, locale }: WorkspaceMenuProps) {
    const labels = demoLabels[locale];
    const native = (id: NativeCommand) => ({ id, label: labels[id], run: () => demo.runNative(id) });
    // DSH 0.4: разделитель и удаление пространства (300) идут перед удалением worktree (1000).
    const items = [
        native('edit'),
        ...demo.actions.filter(action => action.id !== 'delete-worktree'),
        native('reveal'),
        native('archive'),
        native('delete'),
        ...demo.actions.filter(action => action.id === 'delete-worktree')
    ];
    const icons: Record<string, React.ReactNode> = {
        permissions: <PermissionsMenuIcon />,
        vscode: <VscodeMenuIcon />,
        reveal: <WorkspaceFolderIcon />,
        edit: (
            <svg viewBox="0 0 16 16">
                <path d="M2 14l1-4 9-9 3 3-9 9zM10 3l3 3" />
            </svg>
        ),
        archive: (
            <svg viewBox="0 0 16 16">
                <path d="M1 2h14v3H1zM2 5v9h12V5M6 8h4" />
            </svg>
        ),
        worktree: (
            <svg viewBox="0 0 16 16">
                <circle cx="4" cy="3" r="2" />
                <circle cx="4" cy="13" r="2" />
                <circle cx="12" cy="3" r="2" />
                <path d="M4 5v6M12 5c0 4-8 2-8 6" />
            </svg>
        ),
        delete: <TrashIcon size={16} />,
        'delete-worktree': <TrashIcon size={16} />
    };
    return (
        <div className={styles.workspace}>
            <div className={styles.header}>
                <button
                    type="button"
                    className={styles.title}
                    onClick={() => demo.toggle(!demo.expanded)}
                    onContextMenu={event => {
                        event.preventDefault();
                        demo.toggle(true);
                    }}>
                    <WorkspaceFolderIcon />
                    <strong>{demo.title}</strong>
                </button>
                <Tooltip content={labels.menu} triggerElement="span" side="top">
                    <button
                        type="button"
                        ref={demo.trigger}
                        className={styles.trigger}
                        aria-label={labels.menu}
                        aria-expanded={demo.expanded}
                        onClick={() => demo.toggle(!demo.expanded)}>
                        <svg viewBox="0 0 16 16">
                            <path d="M2 8h.1M8 8h.1M14 8h.1" strokeWidth="3.5" />
                        </svg>
                    </button>
                </Tooltip>
                <IconButton
                    tooltip={labels.session}
                    variant="neutral"
                    disabled={demo.scenario === 'restricted'}
                    onClick={() => demo.runNative('session')}>
                    <svg viewBox="0 0 16 16">
                        <path d="M2 8h12M8 2v12" />
                    </svg>
                </IconButton>
            </div>
            {demo.expanded && (
                <div ref={demo.list} className={styles.menu}>
                    {items.map(item => (
                        <button
                            type="button"
                            key={item.id}
                            onKeyDown={demo.navigate}
                            onFocus={event => revealFocusedButton(event.currentTarget)}
                            data-command={item.id}
                            onClick={() => {
                                demo.toggle(false);
                                item.run();
                            }}>
                            {icons[item.id]}
                            {item.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
