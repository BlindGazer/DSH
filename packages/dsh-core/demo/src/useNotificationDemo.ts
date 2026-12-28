import { useState } from 'react';
import { notificationLabels } from '../../src/constants/localizations/notificationLabels.ts';
import { type DshLocaleCode, type NotificationInput, publishNotification } from '../../src/index.ts';
import { loggerSample, samples } from './notificationSamples.ts';

function publishAll() {
    publishNotification(loggerSample);
    samples.forEach(publishNotification);
}

export function useNotificationDemo(locale: DshLocaleCode) {
    const [turn, setTurn] = useState(0);
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<NotificationInput['severity']>('warning');
    const options = samples.map(sample => ({
        value: sample.severity,
        label: notificationLabels[locale][sample.severity],
        description: sample.title[locale],
        publish: () => publishNotification(sample)
    }));
    const publishSelected = () => options.find(item => item.value === mode)?.publish();
    // Размонтируем только первого клиента, чтобы второй сохранял подписку при передаче очереди.
    const clients = [turn, turn + 1].map(id => ({ id, name: id % 2 ? 'B' : 'A' }));
    return { open, setOpen, mode, setMode, options, publishSelected, publishAll, clients, switchOwner: () => setTurn(value => value + 1) };
}
