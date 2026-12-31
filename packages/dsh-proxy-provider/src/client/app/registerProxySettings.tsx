import { type DshLocalizedClientContext, type DshLocalizedSlotProps, withDshTheme } from '@kalex/dsh-core';
import type { FileTransfer } from '../features/import-export/hooks/useImportExportHandlers.ts';
import { ProviderCardProxyEntry } from '../features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { type ProxyPageProps, ProxySettingsPage, proxyPackage } from '../features/settings-modal/components/ProxySettingsPage.tsx';

export const namespace = 'dsh-proxy-provider';
export interface FormContext {
    readonly active: string;
    readonly files?: FileTransfer;
}

export function registerProxySettings(slots: DshLocalizedClientContext['slots'], useFormContext: () => FormContext, label: () => string) {
    slots.inject('plugins.bundle.config', () =>
        slots.register(
            { name: 'plugins.bundle.config', key: proxyPackage, locale: namespace },
            withDshTheme<ProxyPageProps>(function Page(props) {
                return <ProxySettingsPage {...props} {...useFormContext()} />;
            })
        )
    );
    slots.inject('settings.models.footer', () =>
        slots.register(
            { name: 'settings.models.footer', id: 'dsh-proxy-provider-footer', locale: namespace, order: 50, label },
            withDshTheme<DshLocalizedSlotProps>(function Footer({ t }) {
                return <ModelsFooterProxyEntry t={t} {...useFormContext()} />;
            })
        )
    );
}

const Card = withDshTheme(ProviderCardProxyEntry);

export function registerProxyCard(slots: DshLocalizedClientContext['slots'], key: string) {
    return slots.register({ name: 'settings.models.provider-card', locale: namespace, key }, Card);
}
