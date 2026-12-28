import { type NotificationInput, publishNotification } from '@kalex/dsh-core';
import { type CopyKey, en, ru } from '../shared/constants/localizations/WorkspaceManagerLocalization.ts';

const copy = { en, ru };

export function workspaceNotice(
    severity: NotificationInput['severity'],
    title: CopyKey,
    message: CopyKey | readonly CopyKey[],
    path?: string
) {
    const lines = typeof message === 'string' ? [message] : message;
    publishNotification({
        source: 'Workspace Manager',
        severity,
        title: locale => copy[locale][title],
        message: locale => [...lines.map(key => copy[locale][key]), ...(path ? [path] : [])].join('\n')
    });
}
