import type { DshLocalizedClientContext, DshLocalizedSlotProps, DshSlotRegistrationOptions, DshThemeProps } from '@kalex/dsh-core';
import { createContext, type FunctionComponent, useContext } from 'react';
import { type FormContext, registerProxyCard, registerProxySettings } from '../../src/client/app/registerProxySettings.tsx';
import type { ProviderCardProxyEntryProps } from '../../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import type { ProxyPageProps } from '../../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { BUILTIN_PROVIDER_ENDPOINTS } from '../../src/shared/constants/endpoints.ts';
import { available } from '../../test/fixtures/providers.ts';

export const DemoForm = createContext<FormContext | null>(null);

function useDemoForm() {
    const form = useContext(DemoForm);
    if (!form) throw new Error('Missing demo file handlers');
    return form;
}

// Фиксированный набор слотов демо. Смена языка и темы не пересоздаёт компоненты или подписки.
interface DemoSlots {
    'plugins.bundle.config': ProxyPageProps;
    'settings.models.footer': DshLocalizedSlotProps;
    'settings.models.provider-card': ProviderCardProxyEntryProps;
}

const entries = new Map<string, FunctionComponent<never>>();
const slots: DshLocalizedClientContext['slots'] = {
    inject: (_name, setup) => setup(),
    register<Props extends object>(options: DshSlotRegistrationOptions, component: FunctionComponent<Props>) {
        const id = `${options.name}:${options.key ?? options.id}`;
        entries.set(id, component);
        return () => entries.delete(id);
    }
};

function resolve<Name extends keyof DemoSlots>(name: Name, key: string) {
    const id = `${name}:${key}`;
    const component = entries.get(id);
    if (!component) throw new Error(`Missing demo registration: ${id}`);
    return component as FunctionComponent<DemoSlots[Name] & DshThemeProps>;
}

const providerKey = (id: string) => BUILTIN_PROVIDER_ENDPOINTS[id]?.settingsNs ?? '';
registerProxySettings(slots, useDemoForm, () => 'Proxy Provider');
for (const id of available) registerProxyCard(slots, providerKey(id));
export const SettingsPage = resolve('plugins.bundle.config', '@kalex/dsh-proxy-provider');
export const Footer = resolve('settings.models.footer', 'dsh-proxy-provider-footer');
export const cardFor = (id: string) => resolve('settings.models.provider-card', providerKey(id));
