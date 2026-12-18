import { type DshLocalizedClientContext, type DshLocalizedSlotProps, withDshTheme } from '@kalex/dsh-core';
import { KNOWN_SETTINGS_NS } from '../../shared/constants/endpoints.ts';
import { proxyDictionaries } from '../../shared/constants/localizations/ProxyLocalization.ts';
import { ProxyPluginSettingsAction } from '../features/locale-settings/components/ProxyPluginSettingsAction.tsx';
import { ProviderCardProxyEntry } from '../features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsModal } from '../features/settings-modal/components/ProxySettingsModal.tsx';
import { type ProxyClientSnapshot, proxyStore } from './proxyStore.ts';

const namespace = 'dsh-proxy-provider';
const providerEvents = [
    'settings/document-updated',
    'credentials/record-updated',
    'credentials/reference-updated',
    'llm/adapters-updated'
] as const;

interface ProxyClientContext extends DshLocalizedClientContext {
    readonly remote: {
        $on(event: (typeof providerEvents)[number], listener: () => void): () => void;
    };
    on(event: 'connection/reset', listener: () => void): () => void;
    effect(setup: () => () => void, label: string): void;
}

export const name = 'dsh-proxy-provider-client';
export const inject: readonly string[] = ['slots', 'locale', 'theme', 'remote'];

function refresh(): void {
    void proxyStore.refresh();
}

/**
 * Точка входа клиентского плагина @kalex/dsh-proxy-provider.
 * Регистрирует элементы управления прокси в слотах оболочки DSH.
 */
export function apply(ctx: ProxyClientContext): void {
    ctx.effect(() => ctx.locale.register(namespace, 'en', proxyDictionaries.en), 'proxy: en');
    ctx.effect(() => ctx.locale.register(namespace, 'ru', proxyDictionaries.ru), 'proxy: ru');
    const tLabel = ctx.locale.bind(namespace);
    ctx.effect(() => {
        const disposers = providerEvents.map(event => ctx.remote.$on(event, refresh));
        disposers.push(ctx.on('connection/reset', refresh));
        refresh();
        return () => {
            proxyStore.cancelRefresh();
            for (const dispose of disposers) dispose();
        };
    }, 'proxy: provider updates');

    ctx.slots.inject('plugins.detail.actions', () =>
        ctx.slots.register(
            {
                name: 'plugins.detail.actions',
                id: 'dsh-proxy-provider-settings-action',
                locale: namespace,
                order: 50
            },
            withDshTheme<DshLocalizedSlotProps>(props => <ProxyPluginSettingsAction {...props} active={ctx.locale.getSnapshot().active} />)
        )
    );

    ctx.slots.inject('settings.models.footer', () =>
        ctx.slots.register(
            {
                name: 'settings.models.footer',
                id: 'dsh-proxy-provider-footer',
                locale: namespace,
                order: 50,
                label: () => tLabel('Proxy settings')
            },
            withDshTheme<DshLocalizedSlotProps>(({ t }) => <ModelsFooterProxyEntry t={t} active={ctx.locale.getSnapshot().active} />)
        )
    );

    ctx.slots.inject('settings.models.provider-card', () => {
        const entries = new Map<string, () => void>();
        const Card = withDshTheme(ProviderCardProxyEntry);
        const sync = ({ providers }: ProxyClientSnapshot): void => {
            // Отдельные строки Pi обслуживает общий ключ llm-pi-ai, а не идентификатор маршрута.
            const keys = new Set(KNOWN_SETTINGS_NS);
            for (const { settingsNs } of providers) {
                if (settingsNs !== undefined) keys.add(settingsNs);
            }
            for (const [key, dispose] of entries) {
                if (keys.has(key)) continue;
                dispose();
                entries.delete(key);
            }
            for (const key of keys) {
                if (entries.has(key)) continue;
                try {
                    entries.set(key, ctx.slots.register({ name: 'settings.models.provider-card', locale: namespace, key }, Card));
                } catch {
                    // Занятый ключ одного адаптера не должен блокировать остальные карточки.
                    console.warn('Proxy Provider: provider-card slot unavailable', key);
                }
            }
        };
        sync(proxyStore.snapshot);
        const unsubscribe = proxyStore.subscribe(sync);
        return () => {
            unsubscribe();
            for (const dispose of entries.values()) dispose();
        };
    });
}

export { ModelsFooterProxyEntry, ProviderCardProxyEntry, ProxySettingsModal };
