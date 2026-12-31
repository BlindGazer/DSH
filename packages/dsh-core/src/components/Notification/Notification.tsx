import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from '../../theme/coreStyles.module.scss';
import { coreStyleScopeClass } from '../../theme/styles.ts';
import { Button } from '../Button/Button.tsx';
import { IconButton } from '../Button/IconButton.tsx';
import CloseIcon from '../icons/CloseIcon.tsx';
import { NotificationIcon } from './NotificationIcon.tsx';
import { positionNotification } from './positionNotification.ts';
import { useNotificationMessage } from './useNotificationMessage.ts';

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
        readonly dialogCard?: HTMLElement | undefined;
        readonly heading: string;
        readonly severityLabel?: string;
        readonly closeTooltip?: string;
        readonly writeText?: ((text: string) => Promise<void>) | undefined;
        readonly copied: string;
        readonly selected: string;
        readonly more: string;
        readonly onNext: () => void;
    };
}

/** В очереди старых клиентов имя аккаунта или действие могут быть только в заголовке. */
export function Notification({ inline, severity, title, message, onClose, copyLabel, closeLabel, queue }: NotificationProps) {
    const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
    const context = title && title !== message ? title : '';
    // Заменяем только блок текста. Фокус на кнопке переключения очереди сохраняется.
    const copyKey = `${queue?.id ?? ''}:${title.length}:${title}${message}`;
    const { copy, textRef, status } = useNotificationMessage(copyKey, queue?.id, queue?.writeText);
    const dialogCard = queue?.dialogCard;
    const position = useCallback((notice: HTMLElement | null) => positionNotification(notice, dialogCard), [dialogCard]);
    const notice = (
        <aside
            ref={queue ? position : undefined}
            className={`${coreStyleScopeClass} ${styles['dsh-notification']}`}
            aria-label={queue?.severityLabel ? `${queue.heading} / ${queue.severityLabel}` : queue?.heading}
            data-severity={severity}
            data-queued={queue ? true : undefined}
            data-inline={inline || undefined}>
            {queue ? (
                <>
                    <div
                        className={styles['dsh-notification-heading']}
                        onPointerMove={event =>
                            event.currentTarget.toggleAttribute(
                                'data-pointer',
                                event.target instanceof Element && Boolean(event.target.closest('[data-anchored]'))
                            )
                        }
                        onPointerLeave={event => event.currentTarget.removeAttribute('data-pointer')}
                        onFocusCapture={event => event.currentTarget.removeAttribute('data-pointer')}
                        onKeyDownCapture={event => event.currentTarget.removeAttribute('data-pointer')}>
                        <NotificationIcon kind={severity} />
                        <span>{queue.heading}</span>
                        {queue.more && <Button onClick={queue.onNext}>{queue.more}</Button>}
                        <IconButton
                            variant="neutral"
                            tooltip={status ? queue[status] : copyLabel}
                            anchorTooltip
                            keepTooltipOnClick
                            onClick={copy}>
                            <NotificationIcon kind={status === 'copied' ? 'success' : 'copy'} />
                        </IconButton>
                        <IconButton
                            variant="neutral"
                            label={closeLabel}
                            tooltip={queue.closeTooltip ?? closeLabel}
                            anchorTooltip
                            onClick={onClose}>
                            <CloseIcon />
                        </IconButton>
                    </div>
                    <p
                        key={copyKey}
                        ref={textRef}
                        role={severity === 'error' ? 'alert' : 'status'}
                        className={styles['dsh-notification-text']}>
                        {context && <bdi>{context}</bdi>}
                        {context && (/[.!?:]$/.test(context) ? ' ' : ': ')}
                        <span>{message}</span>
                    </p>
                </>
            ) : (
                <>
                    <div key={copyKey} ref={textRef} className={styles['dsh-notification-text']}>
                        <strong>{title}</strong>
                        {'\n'}
                        <p>{message}</p>
                    </div>
                    <div className={styles['dsh-notification-actions']}>
                        <Button onClick={copy}>{copyLabel}</Button>
                        <Button onClick={onClose}>{closeLabel}</Button>
                    </div>
                </>
            )}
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
