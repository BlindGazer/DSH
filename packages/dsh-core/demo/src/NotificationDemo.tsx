import { Button, CoreLocalization, type DshLocaleCode, type DshThemeId, Modal, NotificationHost, RadioCardGroup } from '../../src/index.ts';
import { DemoClipboard } from './DemoClipboard.tsx';
import styles from './notificationDemo.module.scss';
import { demoCopy } from './notificationSamples.ts';
import { useDemoClipboard } from './useDemoClipboard.ts';
import { useNotificationDemo } from './useNotificationDemo.ts';

interface NotificationDemoProps {
    readonly theme: DshThemeId;
    readonly locale: DshLocaleCode;
    readonly onChangeLanguage: () => void;
}

export function NotificationDemo({ theme, locale, onChangeLanguage }: NotificationDemoProps) {
    const { open, setOpen, mode, setMode, options, publishSelected, publishLogger, publishAll, publishTypes, clients, switchOwner } =
        useNotificationDemo(locale);
    const clipboard = useDemoClipboard();
    const copy = demoCopy[locale];
    const labels = CoreLocalization[locale];

    return (
        <section className={styles.panel}>
            <h2>{copy.heading}</h2>
            <p>{copy.description}</p>
            <div className="row">
                {options.map(option => (
                    <Button key={option.value} onClick={option.publish}>
                        {option.label}
                    </Button>
                ))}
                <Button onClick={publishLogger}>{copy.logger}</Button>
            </div>
            <div className="row">
                <Button onClick={publishTypes}>{copy.types}</Button>
                <Button onClick={publishAll}>{copy.all}</Button>
                <Button onClick={switchOwner}>
                    {copy.owner} ({clients[0]?.name})
                </Button>
                <Button variant="primary" onClick={() => setOpen(true)}>
                    {copy.dialog}
                </Button>
            </div>
            <DemoClipboard locale={locale} state={clipboard} />
            {clients.map(client => (
                <div key={client.id} data-client={client.name}>
                    <NotificationHost locale={locale} theme={theme} writeText={clipboard.writeText} />
                </div>
            ))}
            <Modal
                open={open}
                onClose={() => setOpen(false)}
                initialFocus="dialog"
                title={<span className={styles.title}>{copy.title}</span>}
                closeLabel={labels.Close}
                cardClassName={styles.dialog ?? ''}
                bodyClassName={styles.body}
                footer={
                    <>
                        <Button onClick={() => setOpen(false)}>{labels.Close}</Button>
                        <Button variant="primary" onClick={publishSelected}>
                            {copy.publish}
                        </Button>
                    </>
                }>
                <p>{copy.hint}</p>
                <div>
                    <Button onClick={onChangeLanguage}>{copy.language}</Button>
                </div>
                <RadioCardGroup layout="vertical" name="sample-mode" label={copy.mode} options={options} value={mode} onChange={setMode} />
            </Modal>
        </section>
    );
}
