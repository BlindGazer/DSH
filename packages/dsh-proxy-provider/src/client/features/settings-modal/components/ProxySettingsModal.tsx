import type { DshLocalizedSlotProps } from '@kalex/dsh-core';
import { useEffect } from 'react';
import { proxyStore, useProxyStore } from '../../../app/proxyStore.ts';
import { ProxySettingsContent } from './ProxySettingsContent.tsx';

export interface ProxySettingsModalProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly open: boolean;
    readonly onClose: () => void;
}

/**
 * Модальное окно управления профилями прокси, маршрутизацией провайдеров и экспортом/импортом.
 */
export function ProxySettingsModal(props: ProxySettingsModalProps) {
    const snap = useProxyStore();
    const { open } = props;
    useEffect(() => {
        if (open) void proxyStore.refresh();
    }, [open]);
    // Ответы из прежней сессии не должны менять новый черновик после возврата прав.
    return <ProxySettingsContent key={snap.error === 'proxyOwnerRequired' ? 'denied' : proxyStore.lifetime} {...props} snap={snap} />;
}
