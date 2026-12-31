import { type DshLocalizedSlotProps, type DshSlotsService, type DshThemeProps, withDshTheme } from '@kalex/dsh-core';
import type { DshLocalizedSlotRegistrationOptions } from '@kalex/dsh-core/models/DshLocalization.ts';
import type { FunctionComponent } from 'react';
import { type LoggerSettingsRemote, TYPERT_REMOTE } from '../shared/remote.ts';
import { LoggerSettingsSection } from './LoggerSettingsSection.tsx';

export const namespace = 'settings.logger';
const pageSlot = 'plugins.bundle.config';
const name = TYPERT_REMOTE.package;

export interface LoggerPageProps extends DshLocalizedSlotProps, DshThemeProps {
    readonly view: 'page' | 'summary';
    readonly packageName?: string;
}

interface LoggerSlots {
    inject: DshSlotsService['inject'];
    register(options: DshLocalizedSlotRegistrationOptions, component: FunctionComponent<LoggerPageProps>): () => void;
}

export function registerLoggerSettings(slots: LoggerSlots, remote: LoggerSettingsRemote): void {
    slots.inject(pageSlot, () =>
        slots.register(
            { name: pageSlot, key: name, id: 'dsh-logger', order: 70, locale: namespace },
            withDshTheme<LoggerPageProps>(({ view, packageName = name, t }) =>
                view === 'page' && packageName === name ? <LoggerSettingsSection remote={remote} text={t} /> : null
            )
        )
    );
}
