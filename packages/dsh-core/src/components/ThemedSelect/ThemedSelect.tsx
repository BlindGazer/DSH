import { useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TestId } from '../../constants/testId.ts';
import type { SelectOption } from '../../models/SelectOption.ts';
import styles from '../../theme/coreStyles.module.scss';
import { coreStyleScopeClass } from '../../theme/styles.ts';
import { cx } from '../../utils/classNames.ts';
import { FieldError } from '../FieldError/FieldError.tsx';
import { Tooltip } from '../Tooltip/Tooltip.tsx';
import { useThemedSelect } from './useThemedSelect.ts';

/**
 * Свойства выпадающего списка ThemedSelect.
 */
export interface ThemedSelectProps<TValue extends string = string> {
    readonly value: TValue;
    readonly size?: 'small' | 'standard';
    readonly options: ReadonlyArray<SelectOption<TValue>>;
    readonly onChange: (nextValue: TValue) => void;
    readonly disabled?: boolean;
    readonly fullWidth?: boolean;
    readonly showCheckmark?: boolean;
    readonly className?: string;
    readonly triggerClassName?: string;
    readonly menuClassName?: string;
    readonly optionClassName?: string;
    readonly id?: string;
    readonly error?: string | undefined;
    readonly search?: { readonly placeholder: string; readonly emptyText: string };
}

/** Выпадающий список с поиском и управлением с клавиатуры в теме открывшего его поля. */
export function ThemedSelect<TValue extends string = string>(props: ThemedSelectProps<TValue>) {
    const {
        size = 'standard',
        disabled = false,
        fullWidth,
        showCheckmark,
        className,
        triggerClassName,
        menuClassName,
        optionClassName,
        id,
        error,
        search
    } = props;
    const {
        rootRef,
        triggerRef,
        menuRef,
        searchRef,
        target,
        placement,
        open,
        toggle,
        query,
        changeQuery,
        visibleOptions,
        selectedOption,
        activeIndex,
        setActiveIndex,
        choose,
        handleKeyDown
    } = useThemedSelect(props);
    const labelRef = useRef<HTMLSpanElement>(null);
    const label = selectedOption?.label ?? '';
    const truncated = useCallback(() => {
        const element = labelRef.current;
        return Boolean(label && !open && !disabled && element && element.scrollWidth > element.clientWidth);
    }, [label, open, disabled]);
    return (
        <div
            ref={rootRef}
            className={cx(
                coreStyleScopeClass,
                styles['dsh-select'],
                size === 'small' && styles['dsh-select-sm'],
                fullWidth && styles['dsh-select-full'],
                className
            )}
            data-size={size}>
            <Tooltip triggerElement="span" side="top" content={label} canShow={truncated}>
                <button
                    ref={triggerRef}
                    type="button"
                    id={id}
                    data-invalid={error ? true : undefined}
                    data-testid={TestId.Common.SelectTrigger}
                    className={cx(styles['dsh-select-trigger'], triggerClassName)}
                    disabled={disabled}
                    onKeyDown={handleKeyDown}
                    onClick={toggle}>
                    <span ref={labelRef} className={styles['dsh-select-label']}>
                        {label}
                    </span>
                    <svg
                        width={14}
                        height={14}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round">
                        <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
                    </svg>
                </button>
                <FieldError error={error} />
            </Tooltip>
            {target
                ? createPortal(
                      <div
                          ref={menuRef}
                          popover={typeof HTMLElement.prototype.showPopover === 'function' ? 'manual' : undefined}
                          // Положение и размеры зависят от измеренного поля и места с обеих сторон окна.
                          style={placement}
                          data-testid={TestId.Common.SelectMenu}
                          className={cx(styles['dsh-select-menu'], menuClassName)}>
                          {search ? (
                              <input
                                  ref={searchRef}
                                  className={cx(styles['dsh-input'], styles['dsh-select-search'])}
                                  placeholder={search.placeholder}
                                  value={query}
                                  disabled={disabled}
                                  onKeyDown={handleKeyDown}
                                  onChange={event => changeQuery(event.currentTarget.value)}
                              />
                          ) : null}
                          {visibleOptions.length === 0 && search ? <div>{search.emptyText}</div> : null}
                          {visibleOptions.map((option, index) => {
                              const isSelected = option.value === selectedOption?.value;
                              return (
                                  <button
                                      key={option.value}
                                      type="button"
                                      data-testid={TestId.Common.SelectOption}
                                      tabIndex={-1}
                                      disabled={option.disabled}
                                      className={cx(styles['dsh-select-option'], index === activeIndex && styles.active, optionClassName)}
                                      onKeyDown={handleKeyDown}
                                      onMouseEnter={option.disabled ? undefined : () => setActiveIndex(index)}
                                      onClick={() => choose(index)}>
                                      <span>{option.label}</span>
                                      {showCheckmark && isSelected ? <span>✓</span> : undefined}
                                  </button>
                              );
                          })}
                      </div>,
                      target
                  )
                : undefined}
        </div>
    );
}
