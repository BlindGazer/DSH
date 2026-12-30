import { useEffect, useState } from 'react';

/** В демо результат виден на странице, системный буфер не используется. */
export function useDemoClipboard() {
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
    return {
        deny,
        setDeny,
        delayed: Boolean(delay),
        setDelayed: (checked: boolean) => setDelay(checked ? Promise.withResolvers<void>() : undefined),
        requests,
        clipboard,
        writeText
    };
}
