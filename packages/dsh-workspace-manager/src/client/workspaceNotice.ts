import { type DshLocaleCode, type NotificationInput, publishNotification } from '@kalex/dsh-core';
import { type CopyKey, en, ru } from '../shared/constants/localizations/WorkspaceManagerLocalization.ts';

const copy = { en, ru };

interface NoticeContext {
    readonly title?: CopyKey;
    readonly target?: string;
    readonly path?: string;
}

export function workspaceNotice(
    severity: NotificationInput['severity'],
    message: CopyKey | readonly CopyKey[],
    { title, target, path }: NoticeContext = {}
) {
    const lines = typeof message === 'string' ? [message] : message;
    publishNotification({
        source: 'Workspace Manager',
        severity,
        ...(title ? { title: (locale: DshLocaleCode) => copy[locale][title] } : {}),
        message: locale => {
            const text = lines.map(key => copy[locale][key].replace('{target}', () => target ?? ''));
            if (path && path !== target) text.push(path);
            return text.join('\n');
        }
    });
}
