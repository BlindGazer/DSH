import { type DshActiveLocale, type DshLocalizedClientContext, withDshTheme } from '@kalex/dsh-core';
import { CLIENT_PLUGIN_ID, PACKAGE_ID } from '../../shared/constants/constants.ts';
import { PluginSettingsAction, type PluginSettingsActionProps, PluginSettingsView } from '../features/global-settings/PluginSettings.tsx';
import { RouterViewBoundary } from './RouterViewBoundary.tsx';

export function registerRouterSlots(
    slots: DshLocalizedClientContext['slots'],
    useActiveLocale: () => DshActiveLocale,
    label: () => string
) {
    const locale = CLIENT_PLUGIN_ID;
    slots.inject('conversation.view', () =>
        slots.register<{ sessionId: string }>(
            { name: 'conversation.view', id: 'agents-router', order: 30, locale, label },
            withDshTheme(function Conversation({ sessionId, t }) {
                return <RouterViewBoundary key={sessionId} sessionId={sessionId} t={t} locale={useActiveLocale()} />;
            })
        )
    );
    slots.inject('plugins.detail.actions', () =>
        slots.register<Omit<PluginSettingsActionProps, 't'>>(
            { name: 'plugins.detail.actions', id: 'agents-router-settings-action', order: 30, locale },
            withDshTheme(PluginSettingsAction)
        )
    );
    slots.inject('plugins.bundle.config', () =>
        slots.register(
            { name: 'plugins.bundle.config', key: PACKAGE_ID, id: 'agents-router-global-settings', order: 30, locale },
            withDshTheme(PluginSettingsView)
        )
    );
}
