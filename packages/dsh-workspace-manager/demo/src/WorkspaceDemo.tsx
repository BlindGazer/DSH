import { Button, type DshLocaleCode, type DshThemeMode, Tabs, TextField, ThemedSelect } from '@kalex/dsh-core';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
import { WorkspaceDialog } from '../../src/client/features/WorkspaceDialog.tsx';
import { en, ru } from '../../src/shared/constants/localizations/WorkspaceManagerLocalization.ts';
import { demoLabels, type Scenario } from './constants/localizations/demo.ts';
import { useWorkspaceDemo } from './hooks/useWorkspaceDemo.ts';
import type { DemoRuntime, DemoSlotProps } from './runtime.ts';
import styles from './WorkspaceDemo.module.scss';
import { WorkspaceMenu } from './WorkspaceMenu.tsx';

interface WorkspaceDemoProps {
    readonly locale: DshLocaleCode;
    readonly theme: DshThemeMode;
    readonly runtime: DemoRuntime;
}

export function WorkspaceDemo({ locale, theme, runtime }: WorkspaceDemoProps) {
    const demo = useWorkspaceDemo(runtime, locale);
    const labels = demoLabels[locale];
    const copy = locale === 'ru' ? ru : en;
    const dictionary: Readonly<Record<string, string>> = copy;
    const slotProps: DemoSlotProps = {
        t: key => dictionary[key] ?? key,
        useTheme: select => select({ active: { colorScheme: theme } }),
        renderFactorySlot: (_name, { onPicked, onCancel, onError }) => (
            <WorkspaceDialog
                open
                title={copy.browse}
                closeLabel={copy.close}
                onClose={onCancel}
                footer={
                    <>
                        <Button onClick={() => onError(labels.pickFailure)}>{labels.pickFailure}</Button>
                        <Button onClick={onCancel}>{copy.cancel}</Button>
                    </>
                }>
                <Button onClick={() => onPicked('D:\\Git\\worktrees')}>D:\Git\worktrees</Button>
            </WorkspaceDialog>
        )
    };
    const render = (name: string, revision = 0) =>
        runtime.slots
            .filter(slot => slot.name === name)
            .map(({ id, Component }) => {
                const version = name === 'shell.overlay' && id === '@kalex/dsh-workspace-manager.vscode' ? demo.vscodeRevision : revision;
                return <Component key={`${id}:${version}`} {...slotProps} />;
            });
    const renderIcon = (key: string) => {
        const Icon = runtime.slots.find(slot => slot.name === 'contextMenu.icon' && slot.key === key)?.Component;
        return Icon ? <Icon {...slotProps} /> : null;
    };
    const editing = demo.command === 'edit';
    return (
        <div className={styles.demo} data-tab={demo.tab}>
            <Tabs
                className={styles.tabs ?? ''}
                items={[
                    { value: 'menu', label: labels.menu },
                    { value: 'page', label: labels.page },
                    { value: 'settings', label: labels.settings }
                ]}
                activeValue={demo.tab}
                onChange={demo.setTab}
            />
            <div className={styles.examples}>
                <div className={styles.scenario}>
                    <label htmlFor="workspace-example">{labels.scenario}</label>
                    <ThemedSelect<Scenario>
                        id="workspace-example"
                        fullWidth
                        value={demo.scenario}
                        onChange={demo.choose}
                        search={{ placeholder: labels.search, emptyText: labels.noMatches }}
                        options={(Object.keys(labels.examples) as Scenario[]).map(value => ({ value, label: labels.examples[value] }))}
                    />
                </div>
                {demo.vscodeCounts && (
                    <div className={styles.counts}>
                        <div>
                            {labels.searches}: {demo.vscodeCounts.searches}, {labels.launches}: {demo.vscodeCounts.launches}
                        </div>
                        <div>
                            {labels.reconnect} ({demo.vscodeRevision})
                        </div>
                    </div>
                )}
            </div>
            {demo.tab === 'page' ? (
                <div className={styles.panel}>
                    <PluginPage title="Workspace Manager" locale={locale}>
                        {render('plugins.bundle.config', demo.loadKey)}
                    </PluginPage>
                </div>
            ) : demo.tab === 'settings' ? (
                <div className={styles.panel}>
                    <h2 className={styles.sectionTitle}>{copy.globalTitle}</h2>
                    {render('settings.section', demo.loadKey)}
                </div>
            ) : (
                <WorkspaceMenu demo={demo} locale={locale} renderIcon={renderIcon} />
            )}
            {render('shell.overlay')}
            {demo.command && (
                <WorkspaceDialog
                    open
                    title={labels[demo.command]}
                    closeLabel={copy.close}
                    onClose={demo.cancel}
                    footer={
                        <>
                            <Button onClick={demo.cancel}>{copy.cancel}</Button>
                            <Button
                                variant={editing ? 'primary' : 'danger'}
                                disabled={editing && !demo.draft.trim()}
                                onClick={demo.confirm}>
                                {editing ? copy.save : labels[demo.command]}
                            </Button>
                        </>
                    }>
                    {editing ? (
                        <label htmlFor="demo-workspace-name">
                            {labels.name}
                            <TextField id="demo-workspace-name" value={demo.draft} onChange={demo.setDraft} />
                        </label>
                    ) : (
                        labels.confirm
                    )}
                </WorkspaceDialog>
            )}
        </div>
    );
}
