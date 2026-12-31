import {
    type DshLocaleCode,
    type DshLocalizedClientContext,
    type DshLocalizedSlotProps,
    type DshSlotRegistrationOptions,
    type DshThemeProps,
    getDshTheme,
    useEffectiveTheme
} from '@kalex/dsh-core';
import { createContext, type FunctionComponent, useContext } from 'react';
import { registerRouterSlots } from '../../src/client/app/registerRouterSlots.tsx';
import type { PluginSettingsActionProps } from '../../src/client/features/global-settings/PluginSettings.tsx';
import { PACKAGE_ID } from '../../src/shared/constants/constants.ts';
import { translate } from './translate.ts';

interface DemoSlots {
    'conversation.view': { sessionId: string };
    'plugins.detail.actions': PluginSettingsActionProps;
    'plugins.bundle.config': { view: 'page' };
}

const ActiveLocale = createContext<DshLocaleCode>('ru');

function useDemoLocale() {
    return useContext(ActiveLocale);
}

const entries = new Map<string, FunctionComponent<never>>();
const slots: DshLocalizedClientContext['slots'] = {
    inject: (_name, setup) => setup(),
    register<Props extends object>(options: DshSlotRegistrationOptions, component: FunctionComponent<Props>) {
        const id = `${options.name}:${options.key ?? options.id}`;
        if (entries.has(id)) throw new Error(`Duplicate demo registration: ${id}`);
        entries.set(id, component);
        return () => entries.delete(id);
    }
};

function resolve<Name extends keyof DemoSlots>(name: Name, key: string) {
    const id = `${name}:${key}`;
    const component = entries.get(id);
    if (!component) throw new Error(`Missing demo registration: ${id}`);
    return component as FunctionComponent<DemoSlots[Name] & DshLocalizedSlotProps & DshThemeProps>;
}

// Регистрации живут дольше сцены: смена языка не должна прерывать опрос или сбрасывать черновик.
registerRouterSlots(slots, useDemoLocale, () => translate(document.documentElement.lang === 'en' ? 'en' : 'ru')('router'));
const Conversation = resolve('conversation.view', 'agents-router');
export const RegisteredAction = resolve('plugins.detail.actions', 'agents-router-settings-action');
export const RegisteredSettings = resolve('plugins.bundle.config', PACKAGE_ID);

export function useDemoThemeProps(): DshThemeProps {
    const colorScheme = getDshTheme(useEffectiveTheme()).baseMode;
    return { useTheme: selector => selector({ active: { colorScheme } }) };
}

interface RegisteredRouterProps {
    readonly locale: DshLocaleCode;
}

export function RegisteredRouter({ locale }: RegisteredRouterProps) {
    const theme = useDemoThemeProps();
    return (
        <ActiveLocale value={locale}>
            <Conversation sessionId="demo" t={translate(locale)} {...theme} />
        </ActiveLocale>
    );
}
