import {
    Button,
    Checkbox,
    CoreLocalization,
    type DshLocaleCode,
    type DshThemeId,
    Modal,
    NotificationHost,
    RadioCardGroup
} from '../../src/index.ts';
import styles from './notificationDemo.module.scss';
import { demoCopy } from './notificationSamples.ts';
import { useNotificationDemo } from './useNotificationDemo.ts';

interface NotificationDemoProps {
    readonly theme: DshThemeId;
    readonly locale: DshLocaleCode;
    readonly onChangeLanguage: () => void;
}

export function NotificationDemo({ theme, locale, onChangeLanguage }: NotificationDemoProps) {
    const {
        open,
        setOpen,
        mode,
        setMode,
        options,
        publishSelected,
        publishAll,
        publishTypes,
        clients,
        switchOwner,
        deny,
        setDeny,
        delayed,
        setDelayed,
        requests,
        clipboard,
        writeText
    } = useNotificationDemo(locale);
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
            <label className="row" htmlFor="demo-deny-clipboard">
                <Checkbox id="demo-deny-clipboard" checked={deny} onChange={setDeny} />
                {copy.deny}
            </label>
            <label className="row" htmlFor="demo-delay-clipboard">
                <Checkbox id="demo-delay-clipboard" checked={delayed} onChange={setDelayed} />
                {copy.delay}
            </label>
            <p>
                {copy.writes}: {requests}
            </p>
            <p>
                {copy.clipboard}: <output>{clipboard}</output>
            </p>
            {clients.map(client => (
                <div key={client.id} data-client={client.name}>
                    <NotificationHost locale={locale} theme={theme} writeText={writeText} />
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
