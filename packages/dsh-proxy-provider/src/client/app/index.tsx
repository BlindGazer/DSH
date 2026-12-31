import { type DshLocalizedClientContext, registerNotificationHost } from '@kalex/dsh-core';
import { KNOWN_SETTINGS_NS } from '../../shared/constants/endpoints.ts';
import { proxyDictionaries } from '../../shared/constants/localizations/ProxyLocalization.ts';
import { ProviderCardProxyEntry } from '../features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsModal } from '../features/settings-modal/components/ProxySettingsModal.tsx';
import { type ModelDirectories, observeCatalog } from './modelCatalog.ts';
import { type ProxyClientSnapshot, proxyStore } from './proxyStore.ts';
import { namespace, registerProxyCard, registerProxySettings } from './registerProxySettings.tsx';

const providerEvents = [
    'settings/document-updated',
    'credentials/record-updated',
    'credentials/reference-updated',
    'llm/adapters-updated',
    'llm/models-updated'
] as const;

interface ProxyClientContext extends DshLocalizedClientContext {
    readonly modelDirectories: ModelDirectories;
    readonly remote: {
        $on(event: (typeof providerEvents)[number], listener: () => void): () => void;
    };
    on(event: 'connection/reset', listener: () => void): () => void;
    effect(setup: () => () => void, label: string): void;
}

export const name = 'dsh-proxy-provider-client';
export const inject: readonly string[] = ['slots', 'locale', 'theme', 'remote', 'modelDirectories'];

/**
 * Точка входа клиентского плагина @kalex/dsh-proxy-provider.
 * Регистрирует элементы управления прокси в слотах оболочки DSH.
 */
export function apply(ctx: ProxyClientContext): void {
    ctx.effect(() => ctx.locale.register(namespace, 'en', proxyDictionaries.en), 'proxy: en');
    ctx.effect(() => ctx.locale.register(namespace, 'ru', proxyDictionaries.ru), 'proxy: ru');
    const tLabel = ctx.locale.bind(namespace);
    registerNotificationHost(ctx, namespace, 'dsh-proxy-provider-notifications');
    ctx.effect(() => {
        const catalog = observeCatalog(ctx.modelDirectories);
        const refresh = () => {
            void proxyStore.refresh();
            catalog.refresh();
        };
        const disposers = providerEvents.map(event => ctx.remote.$on(event, refresh));
        disposers.push(
            ctx.on('connection/reset', () => {
                proxyStore.cancelRefresh(proxyStore.snapshot.modalOpen);
                refresh();
            })
        );
        let denied = false;
        disposers.push(
            proxyStore.subscribe(snapshot => {
                if (denied && !snapshot.loading && !snapshot.error) catalog.refresh();
                denied = snapshot.error === 'proxyOwnerRequired';
            })
        );
        refresh();
        return () => {
            catalog.dispose();
            proxyStore.cancelRefresh();
            for (const dispose of disposers) dispose();
        };
    }, 'proxy: provider updates');

    registerProxySettings(
        ctx.slots,
        () => ({ active: ctx.locale.getSnapshot().active }),
        () => tLabel('Proxy settings')
    );

    ctx.slots.inject('settings.models.provider-card', () => {
        const entries = new Map<string, () => void>();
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
                    entries.set(key, registerProxyCard(ctx.slots, key));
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
