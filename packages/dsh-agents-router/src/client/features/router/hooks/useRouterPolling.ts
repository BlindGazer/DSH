import { useEffect, useRef } from 'react';

export function useRouterPolling(enabled: boolean | undefined, start: () => () => void, reload: () => Promise<boolean>): void {
    const initialized = useRef(false);
    useEffect(() => {
        // Первый запрос видимой панели принадлежит опросу. Скрытой достаточно одного чтения.
        if (enabled === undefined) return undefined;
        if (enabled) {
            initialized.current = true;
            return start();
        }
        if (initialized.current) return undefined;
        let active = true;
        queueMicrotask(() => {
            if (!active) return;
            initialized.current = true;
            void reload();
        });
        return () => {
            active = false;
        };
    }, [enabled, start, reload]);
}
