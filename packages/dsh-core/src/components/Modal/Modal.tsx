import { createElement, Fragment, type ReactNode } from 'react';

import { TestId } from '../../constants/testId.ts';
import styles from '../../theme/coreStyles.module.scss';
import { cx } from '../../utils/classNames.ts';
import CloseIcon from '../icons/CloseIcon.tsx';
import { Tooltip } from '../Tooltip/Tooltip.tsx';
import { useModalFocus } from './useModalFocus.ts';

/**
 * Свойства модального окна Modal дизайн-системы @kalex/dsh-core.
 */
export interface ModalProps {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly title?: ReactNode;
    readonly headerExtra?: ReactNode;
    readonly footer?: ReactNode;
    readonly description?: ReactNode;
    readonly closeLabel?: string;
    readonly closeDisabled?: boolean;
    readonly initialFocus?: 'first' | 'dialog';
    readonly 'aria-label'?: string;
    readonly backdropClassName?: string;
    readonly cardClassName?: string;
    readonly headerClassName?: string | undefined;
    readonly bodyClassName?: string | undefined;
    readonly footerClassName?: string | undefined;
    readonly children: ReactNode;
}

/**
 * Универсальное модальное окно с поддержкой активной темы DSH, клавиши Escape и закрытия по клику вне карточки.
 */
export function Modal({
    open,
    onClose,
    title,
    headerExtra,
    footer,
    description,
    closeLabel = 'Close',
    closeDisabled = false,
    initialFocus = 'first',
    'aria-label': dialogLabel,
    backdropClassName,
    cardClassName,
    headerClassName,
    bodyClassName,
    footerClassName,
    children
}: ModalProps) {
    const { cardRef, dockRef } = useModalFocus(open, initialFocus, onClose, closeDisabled);

    // Пустой фрагмент совместим с React 18, где компонент не может возвращать undefined.
    if (!open) return createElement(Fragment);

    return (
        <div data-testid={TestId.Common.ModalBackdrop} className={cx(styles['dsh-modal-backdrop'], backdropClassName)}>
            <button
                type="button"
                className={styles['dsh-modal-backdrop-control']}
                tabIndex={-1}
                onClick={onClose}
                disabled={closeDisabled}
            />
            <div
                ref={cardRef}
                tabIndex={-1}
                {...(dialogLabel ? { role: 'dialog', 'aria-label': dialogLabel, 'aria-modal': true } : {})}
                data-testid={TestId.Common.ModalCard}
                className={cx(styles['dsh-modal-card'], cardClassName)}>
                {title !== undefined || headerExtra !== undefined ? (
                    <div className={cx(styles['dsh-modal-header'], headerClassName)}>
                        <div className={styles['dsh-modal-title']}>{title}</div>
                        <div className={styles['dsh-modal-actions']}>
                            {headerExtra}
                            <Tooltip content={closeLabel} triggerElement="span" side="bottom">
                                <button
                                    type="button"
                                    data-testid={TestId.Common.ModalClose}
                                    className={styles['dsh-modal-close']}
                                    aria-label={closeLabel}
                                    disabled={closeDisabled}
                                    onClick={onClose}>
                                    <CloseIcon size={16} />
                                </button>
                            </Tooltip>
                        </div>
                    </div>
                ) : undefined}
                {description}
                <div className={cx(styles['dsh-modal-body'], bodyClassName)}>{children}</div>
                {footer !== undefined ? <div className={cx(styles['dsh-modal-footer'], footerClassName)}>{footer}</div> : undefined}
            </div>
            <div ref={dockRef} className={styles['dsh-modal-notifications']} />
        </div>
    );
}
