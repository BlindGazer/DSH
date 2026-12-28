import { type DshLocalizedClientContext, type DshLocalizedSlotProps, registerNotificationHost, withDshTheme } from '@kalex/dsh-core';
import { loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { TYPERT_REMOTE } from '../shared/remote.ts';
import { LoggerSettingsSection } from './LoggerSettingsSection.tsx';
import { createLoggerRemote, type LoggerWireRemote } from './remote.ts';

const namespace = 'settings.logger';
const pageSlot = 'plugins.bundle.config';

interface LoggerPageProps extends DshLocalizedSlotProps {
    readonly view: 'page' | 'summary';
    readonly packageName?: string;
}

export interface LoggerClientContext extends DshLocalizedClientContext {
    readonly remote: { $mount(contribution: typeof TYPERT_REMOTE): Promise<() => void | Promise<void>> };
    get(name: string): LoggerWireRemote | undefined;
    effect(callback: () => () => void, label?: string): void;
}
export const name = '@kalex/dsh-logger';
export const inject = ['slots', 'locale', 'theme', 'remote'];
export async function apply(context: LoggerClientContext): Promise<() => void | Promise<void>> {
    const dispose = await context.remote.$mount(TYPERT_REMOTE);
    try {
        registerSettings(context);
        return dispose;
    } catch (error) {
        await dispose();
        throw error;
    }
}

function registerSettings(context: LoggerClientContext): void {
    const wire = context.get('remote:loggerSettings');
    if (!wire) throw new Error('Logger remote service unavailable');
    context.effect(() => context.locale.register(namespace, 'en', loggerDictionaries.en), 'logger locales (en)');
    context.effect(() => context.locale.register(namespace, 'ru', loggerDictionaries.ru), 'logger locales (ru)');
    const remote = createLoggerRemote(wire);
    context.slots.inject(pageSlot, () =>
        context.slots.register(
            { name: pageSlot, key: name, id: 'dsh-logger', order: 70, locale: namespace },
            withDshTheme<LoggerPageProps>(({ view, packageName = name, t }) =>
                view === 'page' && packageName === name ? <LoggerSettingsSection remote={remote} text={t} /> : null
            )
        )
    );
    registerNotificationHost(context, namespace, 'dsh-logger-notifications');
}
