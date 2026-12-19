import { type DshLocalizedSlotProps, type DshResponsiveProps, Notification, useEffectiveTheme, withDshTheme } from '@kalex/dsh-core';
import { useSyncExternalStore } from 'react';
import { type CopyKey, en, ru } from '../shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { DirectoryPicker, type DirectoryPickerProps } from './features/manage-workspaces/components/DirectoryPicker.tsx';
import { AddirSettingsSection } from './features/manage-workspaces/components/SettingsSection.tsx';
import { WorkspaceEditOverlay } from './features/manage-workspaces/components/WorkspaceEditOverlay.tsx';
import type { WorkspaceEditTarget } from './features/manage-workspaces/models/WorkspaceEditTarget.ts';
import { fetchGlobalConfig, vscodeEnabled } from './features/manage-workspaces/services/addirApi.ts';
import { createDirectoryPicker } from './features/manage-workspaces/services/directoryPicker.ts';
import { createSnapshotStore } from './features/manage-workspaces/services/snapshotStore.ts';
import { installWorkspaceMenu } from './features/manage-workspaces/services/workspaceMenuAdapter.ts';
import { VscodeMenuIcon } from './features/vscode/VscodeMenuIcon.tsx';
import { VscodeOverlay } from './features/vscode/VscodeOverlay.tsx';
import { WorkspaceFeaturesSettings } from './features/vscode/WorkspaceFeaturesSettings.tsx';
import { DeleteWorktreeModal, type DeleteWorktreeModalProps } from './features/worktree/DeleteWorktreeModal.tsx';
import { WorktreeOverlay, type WorktreeRequest } from './features/worktree/WorktreeOverlay.tsx';
import { createWorktreeMenuSource } from './features/worktree/worktreeMenuSource.ts';
import type { WorkspaceItemsSource, WorkspaceManagerClientContext } from './models/WorkspaceManagerClientContext.ts';

export * from './features/manage-workspaces/components/SettingsSection.tsx';
export * from './features/manage-workspaces/components/WorkspaceAddirModal.tsx';
export * from './features/manage-workspaces/services/addirApi.ts';

function workspacePathKey(path: string): string {
    if (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(path)) return path.replaceAll('\\', '/').replace(/\/+$/, '');
    return path.replace(/\/+$/, '');
}

const vscodeIconKey = '@kalex/dsh-workspace-manager.vscode';

export const inject = ['slots', 'locale', 'theme', 'uiResponsive', 'workspaces', 'uiWorkspace', 'sessions', 'contextMenus', 'remoteAccess'];

const namespace = 'dsh-workspace-manager';

export function apply(context: WorkspaceManagerClientContext): void {
    const editRequest = createSnapshotStore<WorkspaceEditTarget | undefined>(undefined);
    const worktreeRequest = createSnapshotStore<WorktreeRequest | undefined>(undefined);
    const deleteRequest = createSnapshotStore<Omit<DeleteWorktreeModalProps, 't' | 'onClose'> | undefined>(undefined);
    const deleteWarnings = createSnapshotStore<readonly CopyKey[]>([]);
    const vscodeRequest = createSnapshotStore<WorkspaceEditTarget | undefined>(undefined);
    const canCreate = (workspaceId: string) => context.remoteAccess.source('workspace', workspaceId, 'session/create');
    const worktreeSources = new WeakMap<WorkspaceEditTarget, ReturnType<typeof createWorktreeMenuSource>>();
    const worktreeSource = (target: WorkspaceEditTarget) => {
        const source = worktreeSources.get(target) ?? createWorktreeMenuSource(target.workspaceId, canCreate(target.workspaceId));
        worktreeSources.set(target, source);
        return source;
    };
    const translateLabel = context.locale.bind(namespace);
    const editor = installWorkspaceMenu(context, () => translateLabel('edit'), editRequest.set);
    const picker = createDirectoryPicker();

    context.effect(() => context.locale.register(namespace, 'en', en), 'workspace-manager: localized copy (en)');
    context.effect(() => context.locale.register(namespace, 'ru', ru), 'workspace-manager: localized copy (ru)');
    context.effect(() => {
        const controller = new AbortController();
        void fetchGlobalConfig(controller.signal).catch(() => undefined);
        return () => controller.abort();
    }, 'workspace-manager: initial settings');
    context.effect(editor.register, 'workspace-manager: edit workspace');
    context.effect(() => picker.dispose, 'workspace-manager: directory picker');
    const { pick } = picker;

    context.effect(
        () =>
            context.contextMenus.register({
                id: '@kalex/dsh-workspace-manager.worktree',
                target: 'workspace',
                order: 150,
                observe: target => [context.locale, canCreate(target.workspaceId), vscodeEnabled],
                resolve: target =>
                    canCreate(target.workspaceId).getSnapshot()
                        ? [
                              {
                                  id: 'worktree',
                                  label: translateLabel('worktreeTitle'),
                                  icon: { key: 'workspace.fork' },
                                  run: () => {
                                      if (worktreeRequest.getSnapshot() || !canCreate(target.workspaceId).getSnapshot()) return;
                                      let workspaceId: string | undefined;
                                      let sessionId: string | undefined;
                                      worktreeRequest.set({
                                          target,
                                          openSession: async path => {
                                              if (!canCreate(target.workspaceId).getSnapshot()) throw new Error('Workspace access revoked');
                                              workspaceId ??= (await context.workspaces.create({ path })).workspaceId;
                                              if (!canCreate(workspaceId).getSnapshot()) throw new Error('Workspace access denied');
                                              sessionId ??= await context.sessions.create({ workspaceId });
                                              context.uiWorkspace.openSession(sessionId);
                                          }
                                      });
                                  }
                              },
                              ...(vscodeEnabled.getSnapshot()
                                  ? [
                                        {
                                            id: 'vscode',
                                            label: translateLabel('vscodeTitle'),
                                            icon: { key: vscodeIconKey },
                                            run: () => {
                                                if (
                                                    vscodeEnabled.getSnapshot() &&
                                                    canCreate(target.workspaceId).getSnapshot() &&
                                                    !vscodeRequest.getSnapshot()
                                                )
                                                    vscodeRequest.set(target);
                                            }
                                        }
                                    ]
                                  : [])
                          ]
                        : []
            }),
        'workspace-manager: worktree menu action'
    );

    context.effect(
        () =>
            context.contextMenus.register({
                id: '@kalex/dsh-workspace-manager.delete-worktree',
                target: 'workspace',
                order: 1000,
                observe: target => [context.locale, canCreate(target.workspaceId), worktreeSource(target)],
                resolve: target => (canCreate(target.workspaceId).getSnapshot() ? deleteMenuActions(target) : [])
            }),
        'workspace-manager: delete worktree menu action'
    );

    context.slots.inject('contextMenu.icon', () =>
        context.slots.register({ name: 'contextMenu.icon', key: vscodeIconKey, id: vscodeIconKey }, VscodeMenuIcon)
    );

    function deleteMenuActions(target: WorkspaceEditTarget) {
        const repository = worktreeSource(target).getRepository();
        if (!repository) return [];
        return [
            {
                id: 'delete-worktree',
                label: translateLabel('worktreeDelete'),
                icon: { key: 'workspace.delete' },
                danger: true,
                run: () => {
                    if (deleteRequest.getSnapshot() || !canCreate(target.workspaceId).getSnapshot()) return;
                    deleteRequest.set({
                        target,
                        repository,
                        onDeleted: async (gitWarnings, checkoutPath) => {
                            const warnings = gitWarnings.map<CopyKey>(code =>
                                code === 'mergeCleanupFailed' ? 'worktreeMergeCleanupFailed' : 'worktreeBranchDeleteFailed'
                            );
                            try {
                                const path = workspacePathKey(checkoutPath);
                                const selected = context.workspaces.list
                                    .getSnapshot()
                                    .items.find(item => workspacePathKey(item.path) === path);
                                if (selected && selected.workspaceId !== target.workspaceId && path !== workspacePathKey(target.path)) {
                                    await context.workspaces.delete(selected.workspaceId);
                                }
                            } catch (error) {
                                console.error('[workspace-manager] Workspace removal failed', error);
                                warnings.push('worktreeWorkspaceDeleteFailed');
                            }
                            deleteWarnings.set(warnings);
                            deleteRequest.set(undefined);
                        }
                    });
                }
            }
        ];
    }

    context.slots.inject('shell.overlay', () =>
        context.slots.register<Pick<DirectoryPickerProps, 'renderFactorySlot'>>(
            { name: 'shell.overlay', id: '@kalex/dsh-workspace-manager.picker' },
            ({ renderFactorySlot }) => <DirectoryPicker picker={picker} renderFactorySlot={renderFactorySlot} />
        )
    );

    context.slots.inject('shell.overlay', () =>
        context.slots.register<DshResponsiveProps>(
            {
                name: 'shell.overlay',
                id: '@kalex/dsh-workspace-manager.editor',
                locale: namespace
            },
            withDshTheme(({ useMobile, t }) => (
                <WorkspaceEditOverlay
                    mobile={useMobile()}
                    editRequest={editRequest}
                    t={t}
                    rename={async (workspaceId, title) => {
                        await context.workspaces.rename(workspaceId, title);
                    }}
                    removeWorkspace={workspaceId => context.workspaces.delete(workspaceId)}
                    pick={pick}
                />
            ))
        )
    );

    context.slots.inject('shell.overlay', () =>
        context.slots.register(
            { name: 'shell.overlay', id: '@kalex/dsh-workspace-manager.worktree', locale: namespace },
            withDshTheme<DshLocalizedSlotProps>(({ t }) => <WorktreeOverlay request={worktreeRequest} t={t} pick={pick} />)
        )
    );

    context.slots.inject('shell.overlay', () =>
        context.slots.register(
            { name: 'shell.overlay', id: '@kalex/dsh-workspace-manager.delete-worktree', locale: namespace },
            withDshTheme<DshLocalizedSlotProps>(({ t }) => {
                const current = useSyncExternalStore(deleteRequest.subscribe, deleteRequest.getSnapshot);
                const warnings = useSyncExternalStore(deleteWarnings.subscribe, deleteWarnings.getSnapshot);
                const theme = useEffectiveTheme();
                if (!current && warnings.length === 0) return null;
                return (
                    <div className="dsh-core-root" data-theme={theme}>
                        {current ? <DeleteWorktreeModal {...current} t={t} onClose={() => deleteRequest.set(undefined)} /> : null}
                        {warnings.length > 0 ? (
                            <Notification
                                severity="warning"
                                title={t('worktreeFolderRemoved')}
                                message={warnings.map(key => t(key)).join('\n')}
                                copyLabel={t('vscodeCopy')}
                                closeLabel={t('close')}
                                onClose={() => deleteWarnings.set([])}
                            />
                        ) : null}
                    </div>
                );
            })
        )
    );

    context.slots.inject('shell.overlay', () =>
        context.slots.register(
            { name: 'shell.overlay', id: '@kalex/dsh-workspace-manager.vscode', locale: namespace },
            withDshTheme<DshLocalizedSlotProps>(({ t }) => <VscodeOverlay request={vscodeRequest} t={t} />)
        )
    );

    context.slots.inject('plugins.bundle.config', () =>
        context.slots.register(
            {
                name: 'plugins.bundle.config',
                key: '@kalex/dsh-workspace-manager',
                id: 'workspace-manager-features',
                order: 30,
                locale: namespace
            },
            withDshTheme<DshLocalizedSlotProps>(({ t }) => <WorkspaceFeaturesSettings t={t} />)
        )
    );

    const list = context.workspaces.list;
    const workspaceItems: WorkspaceItemsSource = {
        subscribe: listener => list.subscribe(listener),
        getSnapshot: () => list.getSnapshot().items
    };
    context.slots.inject('settings.section', () =>
        context.slots.register(
            {
                name: 'settings.section',
                id: '@kalex/dsh-workspace-manager.directories',
                order: 250,
                locale: namespace,
                label: () => translateLabel('globalTitle')
            },
            withDshTheme<DshLocalizedSlotProps>(({ t }) => (
                <AddirSettingsSection t={t} workspaceItems={workspaceItems} openEdit={editor.openEdit} />
            ))
        )
    );
}
