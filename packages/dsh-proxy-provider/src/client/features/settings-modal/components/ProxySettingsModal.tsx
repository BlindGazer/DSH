import type { DshLocalizedSlotProps } from '@kalex/dsh-core';
import { proxyStore, useProxyStore } from '../../../app/proxyStore.ts';
import type { FileTransfer } from '../../import-export/hooks/useImportExportHandlers.ts';
import { useModelsModal } from '../hooks/useSettingsActions.ts';
import { ProxySettings } from './ProxySettings.tsx';

export interface ProxySettingsModalProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly open: boolean;
    readonly onClose: () => void;
    readonly files?: FileTransfer | undefined;
}

export function ProxySettingsModal({ open, ...props }: ProxySettingsModalProps) {
    const snap = useProxyStore();
    useModelsModal(open);
    return open ? <ProxySettings key={proxyStore.lifetime} snap={snap} {...props} /> : null;
}
