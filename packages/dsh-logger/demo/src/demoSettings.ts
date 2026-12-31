import type { FunctionComponent } from 'react';
import { type LoggerPageProps, registerLoggerSettings } from '../../src/client/registerLoggerSettings.tsx';
import type { LoggerSettingsRemote } from '../../src/shared/remote.ts';

export function demoSettings(remote: LoggerSettingsRemote): FunctionComponent<LoggerPageProps> {
    const slot = 'plugins.bundle.config';
    let page: FunctionComponent<LoggerPageProps> | undefined;
    registerLoggerSettings(
        {
            inject(name, setup) {
                if (name !== slot) throw new Error(`Unexpected Logger slot: ${name}`);
                return setup();
            },
            register(options, component) {
                if (page || options.name !== slot || options.key !== '@kalex/dsh-logger' || options.locale !== 'settings.logger') {
                    throw new Error('Invalid Logger settings registration');
                }
                page = component;
                return () => {
                    page = undefined;
                };
            }
        },
        remote
    );
    if (!page) throw new Error('Missing Logger settings registration');
    return page;
}
