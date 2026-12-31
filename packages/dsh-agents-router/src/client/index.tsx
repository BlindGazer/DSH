import { type DshLocalizedClientContext, registerNotificationHost } from '@kalex/dsh-core';
import { CLIENT_PLUGIN_ID } from '../shared/constants/constants.ts';
import { locales } from '../shared/constants/localizations/RouterUiLocalization.ts';
import { registerRouterSlots } from './app/registerRouterSlots.tsx';

export const name = CLIENT_PLUGIN_ID;
export const inject = ['slots', 'locale', 'theme'] as const;

interface RouterClientContext extends DshLocalizedClientContext {
    effect(setup: () => () => void, label: string): void;
}

export function apply(ctx: RouterClientContext): void {
    const namespace = CLIENT_PLUGIN_ID;
    for (const [language, dictionary] of Object.entries(locales)) {
        ctx.effect(() => ctx.locale.register(namespace, language, dictionary), `${namespace}: ${language}`);
    }
    const translateLabel = ctx.locale.bind(namespace);
    registerRouterSlots(
        ctx.slots,
        () => ctx.locale.getSnapshot().active,
        () => translateLabel('router')
    );
    registerNotificationHost(ctx, namespace, 'agents-router-notifications');
}
