import { createPortal } from 'react-dom';
import { notificationLabels } from '../../constants/localizations/notificationLabels.ts';
import { useEffectiveTheme } from '../../hooks/useEffectiveTheme.ts';
import { resolveDshLocale } from '../../hooks/useLocalePreference.ts';
import type { DshThemePreference } from '../../models/DshContext.ts';
import { Notification } from './Notification.tsx';
import { advanceNotification } from './notificationQueue.ts';
import { useNotificationQueue } from './useNotificationQueue.ts';

export interface NotificationHostProps {
    readonly locale: string;
    readonly theme?: DshThemePreference;
    readonly writeText?: (text: string) => Promise<void>;
}

/** Один экземпляр в локализованном shell.overlay каждого клиента. */
export function NotificationHost({ locale, theme, writeText }: NotificationHostProps) {
    const activeTheme = useEffectiveTheme(theme);
    const view = useNotificationQueue();
    const entry = view?.entries[0];
    if (!view || !entry) return null;
    const language = resolveDshLocale('auto', locale);
    const labels = notificationLabels[language];
    const dialog = view.dialogs.at(-1);
    const notice = (
        <Notification
            inline={Boolean(dialog)}
            severity={entry.severity}
            title={entry.title[language]}
            message={entry.message[language]}
            copyLabel={labels.copy}
            closeLabel={labels.close}
            onClose={() => advanceNotification(entry, 'dismiss')}
            queue={{
                id: entry.id,
                dialogCard: dialog?.card,
                heading: entry.source[language],
                severityLabel: labels[entry.severity],
                closeTooltip: labels.closeTooltip,
                writeText,
                copied: labels.copied,
                selected: labels.selected,
                more: view.entries.length > 1 ? `${labels.more}: ${view.entries.length - 1}` : '',
                onNext: () => advanceNotification(entry, 'next')
            }}
        />
    );
    // В окне используем его тему и место в сетке. Само дерево остается у текущего владельца.
    if (dialog) return createPortal(notice, dialog.dock);
    return (
        <div className="dsh-core-root" data-theme={activeTheme}>
            {notice}
        </div>
    );
}
