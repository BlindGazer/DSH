import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ThemedSelectProps } from './ThemedSelect.tsx';
import { useSelectMenu } from './useSelectMenu.ts';

export function useThemedSelect<TValue extends string>({ value, options, onChange, disabled, search }: ThemedSelectProps<TValue>) {
    const rootRef = useRef<HTMLDivElement>(null);
    const { triggerRef, menuRef, target, placement, show, close } = useSelectMenu();
    const open = Boolean(target);
    const keyboardMove = useRef(false);
    const searchRef = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState('');
    const filter = query.trim().toLowerCase();
    const visibleOptions =
        search && filter ? options.filter(option => !option.disabled && option.label.toLowerCase().includes(filter)) : options;
    const selectedIndex = Math.max(
        options.findIndex(option => option.value === value),
        0
    );
    const [activeIndex, setActiveIndex] = useState(selectedIndex);
    const selectedOption = options[selectedIndex];
    const searchable = search !== undefined;

    useEffect(() => {
        if (!open) return;
        const outside = (event: Event) => {
            const node = event.target;
            if (node instanceof Node && !rootRef.current?.contains(node) && !menuRef.current?.contains(node)) close();
        };
        if (disabled) {
            close();
            return;
        }
        const focus = searchable ? searchRef.current : triggerRef.current;
        focus?.focus({ preventScroll: true });
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('focusin', outside, true);
        return () => {
            document.removeEventListener('pointerdown', outside, true);
            document.removeEventListener('focusin', outside, true);
        };
    }, [open, searchable, disabled, triggerRef, menuRef, close]);

    // Сначала известна только ширина. После ограничения высоты показываем активный пункт, не вмешиваясь в прокрутку мышью.
    const lastPlacement = useRef<typeof placement>(undefined);
    useLayoutEffect(() => {
        if (!open || placement?.maxHeight === undefined) return;
        const previous = lastPlacement.current;
        if (!keyboardMove.current && previous?.maxHeight === placement.maxHeight && previous.width === placement.width) return;
        lastPlacement.current = placement;
        keyboardMove.current = false;
        const menu = menuRef.current;
        const option = menu?.children.item(activeIndex + (searchable ? 1 : 0));
        if (!(option instanceof HTMLElement) || !menu) return;
        const item = option.getBoundingClientRect();
        const viewport = menu.getBoundingClientRect();
        const top = searchRef.current?.getBoundingClientRect().bottom ?? viewport.top;
        if (item.top < top) menu.scrollTop += item.top - top;
        if (item.bottom > viewport.bottom) menu.scrollTop += item.bottom - viewport.bottom;
    }, [activeIndex, open, searchable, menuRef, placement]);

    const toggle = () => {
        if (disabled) return;
        if (open) return close();
        setQuery('');
        setActiveIndex(selectedIndex);
        keyboardMove.current = true;
        show();
    };
    const choose = (index: number) => {
        const chosen = visibleOptions[index];
        if (!chosen || chosen.disabled || disabled) return;
        onChange(chosen.value);
        close();
        triggerRef.current?.focus({ preventScroll: true });
    };
    const changeQuery = (text: string) => {
        setQuery(text);
        setActiveIndex(0);
        if (menuRef.current) menuRef.current.scrollTop = 0;
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
        if (open && (event.key === 'Escape' || event.key === 'Tab')) {
            // Tab продолжает обход от поля, а не от конца портала. Escape не должен закрывать диалог.
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
            }
            close();
            triggerRef.current?.focus({ preventScroll: true });
            return;
        }
        if (disabled || !options.length) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
                toggle();
                return;
            }
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            const count = visibleOptions.length;
            for (let step = 1; step <= count; step++) {
                const index = (activeIndex + delta * step + count) % count;
                if (!visibleOptions[index]?.disabled) {
                    keyboardMove.current = true;
                    setActiveIndex(index);
                    break;
                }
            }
        } else if (event.key === 'Enter') {
            event.preventDefault();
            if (open) choose(activeIndex);
            else toggle();
        }
    };
    return {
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
    };
}
