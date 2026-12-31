import { type DshLocaleCode, Modal } from '@kalex/dsh-core';
import { useDemoFile } from './data/useDemoFile.ts';
import styles from './demo.module.scss';
import { RegisteredRouter } from './demoSlots.tsx';
import { demoLabels, translate } from './translate.ts';

export function RouterDemo({ locale = 'ru' }: { locale?: DshLocaleCode }) {
    const file = useDemoFile();
    const labels = demoLabels[locale];
    return (
        <>
            <RegisteredRouter locale={locale} />
            <Modal
                open={Boolean(file.path)}
                onClose={file.close}
                title={labels.filePreview}
                closeLabel={translate(locale)('close')}
                initialFocus="dialog"
                bodyClassName={styles.fields}>
                <code>{file.path}</code>
                <span>{labels.filePreviewHint}</span>
            </Modal>
        </>
    );
}
