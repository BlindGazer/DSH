import { Button, type DshLocaleCode, type DshTranslate, Modal } from '@kalex/dsh-core';
import { type FileChoice, fileChoices } from '../../test/fixtures/demoBackend.ts';
import { demoLabels } from './constants/localizations/demo.ts';
import styles from './ProxyDemo.module.scss';

interface DemoFilePickerProps {
    readonly locale: DshLocaleCode;
    readonly t: DshTranslate;
    readonly choose: (choice: FileChoice | null) => void;
}

export function DemoFilePicker({ locale, t, choose }: DemoFilePickerProps) {
    const labels = demoLabels[locale];
    const cancel = () => choose(null);
    return (
        <Modal
            open
            initialFocus="dialog"
            title={labels.chooseFile}
            aria-label={labels.chooseFile}
            closeLabel={t('Close')}
            onClose={cancel}
            cardClassName={styles.picker ?? ''}
            footer={<Button onClick={cancel}>{t('Cancel')}</Button>}>
            <div className={styles.tools}>
                {fileChoices.map(key => (
                    <Button key={key} onClick={() => choose(key)}>
                        {labels[key]}
                    </Button>
                ))}
            </div>
        </Modal>
    );
}
