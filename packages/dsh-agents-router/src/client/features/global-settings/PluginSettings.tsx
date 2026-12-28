import type { DshLocalizedSlotProps } from '@kalex/dsh-core';
import type React from 'react';
import { PACKAGE_ID } from '../../../shared/constants/constants.ts';
import { SettingsGear } from './SettingsGear.tsx';

export interface PluginSettingsActionProps extends DshLocalizedSlotProps {
    subject?: {
        kind?: string;
        pkg?: { name?: string };
    };
}

export function PluginSettingsAction({ subject, t }: PluginSettingsActionProps): React.JSX.Element | undefined {
    if (subject?.pkg?.name !== PACKAGE_ID) return undefined;
    return <SettingsGear t={t} />;
}

export { GlobalSettingsCard as PluginSettingsView } from './GlobalSettingsCard.tsx';
