import { Button, type DshLocaleCode, type DshThemeMode, Modal, Tabs, TextField, ThemedSelect } from '@kalex/dsh-core';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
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
        renderFactorySlot: (_name, { onPicked, onCancel }) => (
            <Modal
                open
                initialFocus="dialog"
                title={copy.browse}
                closeLabel={copy.close}
                onClose={onCancel}
                footer={<Button onClick={onCancel}>{copy.cancel}</Button>}>
                <Button onClick={() => onPicked('D:\\Git\\worktrees')}>D:\Git\worktrees</Button>
            </Modal>
        )
    };
    const render = (name: string, revision = 0) =>
        runtime.slots.filter(slot => slot.name === name).map(({ id, Component }) => <Component key={`${id}:${revision}`} {...slotProps} />);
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
            {demo.tab === 'page' ? (
                <PluginPage title="Workspace Manager" locale={locale}>
                    {render('plugins.bundle.config', demo.loadKey)}
                </PluginPage>
            ) : demo.tab === 'settings' ? (
                render('settings.section', demo.loadKey)
            ) : (
                <WorkspaceMenu demo={demo} locale={locale} />
            )}
            {render('shell.overlay')}
            {demo.command && (
                <Modal
                    open
                    initialFocus="dialog"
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
                </Modal>
            )}
        </div>
    );
}
