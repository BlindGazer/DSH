import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { fetchGlobalConfig, saveVscodeEnabled, vscodeEnabled } from '../../manage-workspaces/services/addirApi.ts';
import { RejectedSetting } from '../../manage-workspaces/services/RejectedSetting.ts';

export function useVscodeSettings() {
    const enabled = useSyncExternalStore(vscodeEnabled.subscribe, vscodeEnabled.getSnapshot);
    const [ready, setReady] = useState(false);
    const [loadRequested, setLoadRequested] = useState(true);
    const [saving, setSaving] = useState(false);
    const [rejected, setRejected] = useState(false);
    const inFlight = useRef(false);

    useEffect(() => {
        if (!loadRequested) return;
        const controller = new AbortController();
        void fetchGlobalConfig(controller.signal)
            .then(() => {
                if (!controller.signal.aborted) setReady(true);
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                setLoadRequested(false);
            });
        return () => controller.abort();
    }, [loadRequested]);

    const update = async (value: boolean) => {
        if (!ready || inFlight.current) return;
        inFlight.current = true;
        setSaving(true);
        setRejected(false);
        try {
            await saveVscodeEnabled(value);
        } catch (error) {
            if (error instanceof RejectedSetting) setRejected(true);
            else workspaceNotice('error', 'featuresSaveFailed');
        } finally {
            inFlight.current = false;
            setSaving(false);
        }
    };

    return {
        enabled,
        ready,
        saving,
        rejected,
        failed: !loadRequested,
        update,
        retry: () => setLoadRequested(true)
    };
}
