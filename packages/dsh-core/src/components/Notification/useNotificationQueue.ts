import { useState, useSyncExternalStore } from 'react';
import { createNotificationClient } from './notificationQueue.ts';

export function useNotificationQueue() {
    const [client] = useState(createNotificationClient);
    return useSyncExternalStore(client.subscribe, client.snapshot, () => undefined);
}
