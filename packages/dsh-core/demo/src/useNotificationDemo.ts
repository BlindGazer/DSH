import { useState } from 'react';
import { notificationLabels } from '../../src/constants/localizations/notificationLabels.ts';
import { type DshLocaleCode, type NotificationInput, publishNotification } from '../../src/index.ts';
import { fivePlugins, fourTypes, loggerSample, samples } from './notificationSamples.ts';

export function useNotificationDemo(locale: DshLocaleCode) {
    const [turn, setTurn] = useState(0);
    const [open, setOpen] = useState(false);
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
        publishLogger: () => publishNotification(loggerSample),
        publishAll: () => fivePlugins.forEach(publishNotification),
        publishTypes: () => fourTypes.forEach(publishNotification),
        clients,
        switchOwner: () => setTurn(value => value + 1)
    };
}
