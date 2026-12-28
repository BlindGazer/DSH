import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { workspaceNotice } from '../../../workspaceNotice.ts';
import { fetchGlobalConfig, saveVscodeEnabled, vscodeEnabled } from '../../manage-workspaces/services/addirApi.ts';

export function useVscodeSettings() {
    const enabled = useSyncExternalStore(vscodeEnabled.subscribe, vscodeEnabled.getSnapshot);
    const [ready, setReady] = useState(false);
    const [loadRequested, setLoadRequested] = useState(true);
    const [saving, setSaving] = useState(false);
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
        try {
            await saveVscodeEnabled(value);
            workspaceNotice('success', 'featuresTitle', 'saved');
        } catch {
            workspaceNotice('error', 'featuresTitle', 'featuresSaveFailed');
        } finally {
            inFlight.current = false;
            setSaving(false);
        }
    };

    return {
        enabled,
        ready,
        saving,
        failed: !loadRequested,
        update,
        retry: () => setLoadRequested(true)
    };
}
