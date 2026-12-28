import { useState } from 'react';
import { createPortal } from 'react-dom';
import styles from '../../theme/coreStyles.module.scss';
import { coreStyleScopeClass } from '../../theme/styles.ts';
import { Button } from '../Button/Button.tsx';
import { IconButton } from '../Button/IconButton.tsx';
import CloseIcon from '../icons/CloseIcon.tsx';
import { NotificationIcon } from './NotificationIcon.tsx';
import { positionNotification } from './positionNotification.ts';
import { useNotificationCopy } from './useNotificationCopy.ts';

export interface NotificationProps {
    readonly inline?: boolean;
    readonly severity: 'error' | 'warning' | 'info' | 'success';
    readonly title: string;
    readonly message: string;
    readonly onClose: () => void;
    readonly copyLabel: string;
    readonly closeLabel: string;
    readonly queue?: {
        readonly id: number;
        readonly heading: string;
        readonly copied: string;
        readonly selected: string;
        readonly more: string;
        readonly onNext: () => void;
    };
}

/** Постоянное уведомление сохраняет доступ к диагностике до явного закрытия. */
export function Notification({ inline, severity, title, message, onClose, copyLabel, closeLabel, queue }: NotificationProps) {
    const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
    const text = `${title}\n${message}`;
    // Заменяем только блок текста. Фокус на кнопке переключения очереди сохраняется.
    const copyKey = `${queue?.id ?? ''}:${text}`;
    const { copy, textRef, status } = useNotificationCopy(text, copyKey);
    const notice = (
        <aside
            ref={queue && !inline ? positionNotification : undefined}
            className={`${coreStyleScopeClass} ${styles['dsh-notification']}`}
            data-severity={severity}
            data-queued={queue ? true : undefined}
            data-inline={inline || undefined}>
            {queue && (
                <div className={styles['dsh-notification-heading']}>
                    <NotificationIcon kind={severity} />
                    <span>{queue.heading}</span>
                    <IconButton variant="neutral" tooltip={closeLabel} onClick={onClose}>
                        <CloseIcon />
                    </IconButton>
                </div>
            )}
            <div key={copyKey} ref={textRef} className={styles['dsh-notification-text']}>
                <strong>{title}</strong>
                {'\n'}
                <p>{message}</p>
            </div>
            <div className={styles['dsh-notification-actions']}>
                <Button onClick={copy}>
                    {queue && <NotificationIcon kind="copy" />}
                    {copyLabel}
                </Button>
                {queue && status && <span>{queue[status]}</span>}
                {queue?.more && (
                    <Button onClick={queue.onNext}>
                        {queue.more}
                        <NotificationIcon kind="next" />
                    </Button>
                )}
                {!queue && <Button onClick={onClose}>{closeLabel}</Button>}
            </div>
        </aside>
    );
    if (inline) return notice;
    return (
        <>
            <span ref={setAnchor} hidden />
            {anchor ? createPortal(notice, anchor.closest('[data-theme]:not(html)') ?? anchor.ownerDocument.body) : null}
        </>
    );
}
