import { useEffect, useState } from 'react';
import type { GlobalConfig } from '../../../../shared/models/WorkspaceSettings.ts';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { fetchGlobalConfig, saveGlobalConfig } from '../services/addirApi.ts';
import { RejectedSetting } from '../services/RejectedSetting.ts';

export function useGlobalConfig() {
    const [config, setConfig] = useState<GlobalConfig>();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [rejected, setRejected] = useState<keyof GlobalConfig>();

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
        if (key === rejected) setRejected(undefined);
        setConfig(current => (current === undefined ? current : { ...current, [key]: value }));
    };

    const save = async (): Promise<void> => {
        if (config === undefined || busy) return;
        setBusy(true);
        setRejected(undefined);
        try {
            await saveGlobalConfig(config);
        } catch (error) {
            if (error instanceof RejectedSetting && error.field !== 'vscodeEnabled') setRejected(error.field);
            else workspaceNotice('error', 'globalSaveFailed');
        } finally {
            setBusy(false);
        }
    };

    return { config, busy, failed, rejected, retry: () => setFailed(false), update, save };
}
