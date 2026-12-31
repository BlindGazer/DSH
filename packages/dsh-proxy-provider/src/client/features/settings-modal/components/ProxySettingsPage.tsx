import { type DshLocalizedSlotProps, useEffectiveTheme } from '@kalex/dsh-core';
import { proxyStore, useProxyStore } from '../../../app/proxyStore.ts';
import type { FileTransfer } from '../../import-export/hooks/useImportExportHandlers.ts';
import { ProxySettings } from './ProxySettings.tsx';

export const proxyPackage = '@kalex/dsh-proxy-provider';
export interface ProxyPageProps extends DshLocalizedSlotProps {
    readonly view: 'page' | 'summary';
    readonly subject?: { readonly pkg?: { readonly name?: string } };
    readonly files?: FileTransfer;
}

export function ProxySettingsPage({ view, subject, active, t, files }: ProxyPageProps & { readonly active: string }) {
    const theme = useEffectiveTheme();
    const snap = useProxyStore();
    if (view !== 'page' || (subject && subject.pkg?.name !== proxyPackage) || snap.modalOpen) return null;
    return (
        <div className="dsh-core-root" data-theme={theme}>
            <ProxySettings key={proxyStore.lifetime} snap={snap} t={t} active={active} files={files} />
        </div>
    );
}
