import { useEffect, useRef } from 'react';
import { ProxyTestId } from '../../../../shared/constants/testId.ts';

export function useEditorFocus(id: string | undefined, error: string | null, blocked: boolean) {
    const section = useRef<HTMLElement>(null);
    const last = useRef<string | undefined>(undefined);
    useEffect(() => {
        const root = section.current;
        if (!root) return;
        if (blocked) {
            // При переходе из закрытого редактора фокус возвращает инициатор следующего действия.
            if (!id) last.current = undefined;
            return;
        }
        if (id && (id !== last.current || error)) {
            const editor = root.querySelector(`[data-testid="${ProxyTestId.Editor}"]`);
            editor?.querySelector<HTMLInputElement>(error ? 'input[data-invalid]' : 'input')?.focus();
        } else if (!id && last.current) {
            const trigger = Array.from(root.querySelectorAll<HTMLElement>('[data-profile]')).find(
                row => row.dataset.profile === last.current
            );
            (trigger?.querySelector('button') ?? root.querySelector<HTMLButtonElement>('[data-profile-actions] > button'))?.focus();
        }
        last.current = id;
    }, [id, error, blocked]);
    return section;
}
