import { Button, type DshLocaleCode, Modal, SwitchControl, Tabs, TextField } from '@kalex/dsh-core';
import styles from './demo.module.scss';
import { demoLabels, translate } from './translate.ts';
import { useCoreControl } from './useCoreControl.ts';

export function CoreControl({ locale = 'ru' }: { locale?: DshLocaleCode }) {
    const state = useCoreControl();
    const labels = demoLabels[locale];
    const tabs = [
        { value: 'project', label: labels.project },
        { value: 'history', label: labels.history }
    ];
    return (
        <section className={styles.control} aria-label="Контроль Core" data-dialog={state.open ? 'open' : 'closed'}>
            <div className={styles.panel}>
                <strong>{labels.workspace}</strong>
                <Tabs items={tabs} activeValue={state.tab} onChange={state.setTab} />
                <div className={styles.row}>
                    <span>
                        {state.tab === 'project' ? state.name : state.enabled ? `10:15 - ${labels.opened} ${state.name}` : labels.disabled}
                    </span>
                    <Button variant="primary" onClick={state.show}>
                        {labels.dialog}
                    </Button>
                </div>
            </div>
            <Modal
                open={state.open}
                onClose={state.close}
                title={labels.workspace}
                closeLabel={translate(locale)('close')}
                footer={<Button onClick={state.close}>{labels.done}</Button>}>
                <div className={styles.fields}>
                    <label htmlFor="workspace-name">{labels.projectName}</label>
                    <TextField id="workspace-name" value={state.name} onChange={state.setName} />
                    <fieldset className={styles.row}>
                        <legend>{labels.showHistory}</legend>
                        <SwitchControl checked={state.enabled} onChange={state.setEnabled} />
                    </fieldset>
                </div>
            </Modal>
        </section>
    );
}
