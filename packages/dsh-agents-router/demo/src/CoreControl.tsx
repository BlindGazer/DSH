import { Button, Modal, SwitchControl, Tabs, TextField } from '@kalex/dsh-core';
import styles from './demo.module.scss';
import { useCoreControl } from './useCoreControl.ts';

const tabs = [
    { value: 'project', label: 'Проект' },
    { value: 'history', label: 'История' }
];

export function CoreControl() {
    const state = useCoreControl();
    return (
        <section className={styles.control} aria-label="Контроль Core" data-dialog={state.open ? 'open' : 'closed'}>
            <div className={styles.panel}>
                <strong>Рабочая область</strong>
                <Tabs items={tabs} activeValue={state.tab} onChange={state.setTab} />
                <div className={styles.row}>
                    <span>
                        {state.tab === 'project' ? state.name : state.enabled ? `10:15 - открыт проект ${state.name}` : 'История отключена'}
                    </span>
                    <Button variant="primary" onClick={state.show}>
                        Диалог Core
                    </Button>
                </div>
            </div>
            <Modal
                open={state.open}
                onClose={state.close}
                title="Рабочая область"
                closeLabel="Закрыть"
                footer={<Button onClick={state.close}>Готово</Button>}>
                <div className={styles.fields}>
                    <label htmlFor="workspace-name">Название проекта</label>
                    <TextField id="workspace-name" value={state.name} onChange={state.setName} />
                    <fieldset className={styles.row}>
                        <legend>Показывать историю</legend>
                        <SwitchControl checked={state.enabled} onChange={state.setEnabled} />
                    </fieldset>
                </div>
            </Modal>
        </section>
    );
}
