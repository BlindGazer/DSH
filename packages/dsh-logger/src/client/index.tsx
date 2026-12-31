import { type DshLocalizedClientContext, registerNotificationHost } from '@kalex/dsh-core';
import { loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { TYPERT_REMOTE } from '../shared/remote.ts';
import { namespace, registerLoggerSettings } from './registerLoggerSettings.tsx';
import { createLoggerRemote, type LoggerWireRemote } from './remote.ts';

export interface LoggerClientContext extends DshLocalizedClientContext {
    readonly remote: { $mount(contribution: typeof TYPERT_REMOTE): Promise<() => void | Promise<void>> };
    get(name: string): LoggerWireRemote | undefined;
    effect(callback: () => () => void, label?: string): void;
}
export const name = TYPERT_REMOTE.package;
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
    registerLoggerSettings(context.slots, createLoggerRemote(wire));
    registerNotificationHost(context, namespace, 'dsh-logger-notifications');
}
