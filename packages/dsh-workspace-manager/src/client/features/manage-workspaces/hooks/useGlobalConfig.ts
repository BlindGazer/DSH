import { useEffect, useState } from 'react';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { fetchGlobalConfig, type GlobalConfig, saveGlobalConfig } from '../services/addirApi.ts';

export function useGlobalConfig() {
    const [config, setConfig] = useState<GlobalConfig>();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (failed) return;
        const controller = new AbortController();
        fetchGlobalConfig(controller.signal)
            .then(result => {
                if (!controller.signal.aborted) setConfig(result);
            })
            .catch(() => {
                if (!controller.signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [failed]);

    const update = (key: keyof GlobalConfig, value: boolean): void => {
        setConfig(current => (current === undefined ? current : { ...current, [key]: value }));
    };

    const save = async (): Promise<void> => {
        if (config === undefined || busy) return;
        setBusy(true);
        try {
            await saveGlobalConfig(config);
            workspaceNotice('success', 'globalTitle', 'saved');
        } catch {
            workspaceNotice('error', 'globalTitle', 'featuresSaveFailed');
        } finally {
            setBusy(false);
        }
    };

    return { config, busy, failed, retry: () => setFailed(false), update, save };
}
