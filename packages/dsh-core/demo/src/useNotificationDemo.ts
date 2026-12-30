import { useEffect, useState } from 'react';
import { notificationLabels } from '../../src/constants/localizations/notificationLabels.ts';
import { type DshLocaleCode, type NotificationInput, publishNotification } from '../../src/index.ts';
import { fivePlugins, fourTypes, samples } from './notificationSamples.ts';

export function useNotificationDemo(locale: DshLocaleCode) {
    const [turn, setTurn] = useState(0);
    const [open, setOpen] = useState(false);
    const [deny, setDeny] = useState(false);
    const [clipboard, setClipboard] = useState('');
    const [requests, setRequests] = useState(0);
    const [delay, setDelay] = useState<PromiseWithResolvers<void>>();
    // Снятие флажка или уход со страницы завершает ожидающие демо-запросы.
    useEffect(() => () => delay?.resolve(), [delay]);
    const writeText = async (text: string) => {
        setRequests(count => count + 1);
        if (delay) await delay.promise;
        if (deny) throw new Error('Demo clipboard denied');
        setClipboard(text);
    };
    const [mode, setMode] = useState<NotificationInput['severity']>('warning');
    const options = samples.map(sample => ({
        value: sample.severity,
        label: notificationLabels[locale][sample.severity],
        description: sample.source,
        publish: () => publishNotification(sample)
    }));
    const publishSelected = () => options.find(item => item.value === mode)?.publish();
    // Размонтируем только первого клиента, чтобы второй сохранял подписку при передаче очереди.
    const clients = [turn, turn + 1].map(id => ({ id, name: id % 2 ? 'B' : 'A' }));
    return {
        open,
        setOpen,
        mode,
        setMode,
        options,
        publishSelected,
        publishAll: () => fivePlugins.forEach(publishNotification),
        publishTypes: () => fourTypes.forEach(publishNotification),
        clients,
        switchOwner: () => setTurn(value => value + 1),
        deny,
        setDeny,
        delayed: Boolean(delay),
        setDelayed: (checked: boolean) => setDelay(checked ? Promise.withResolvers<void>() : undefined),
        requests,
        clipboard,
        writeText
    };
}
