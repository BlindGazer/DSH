import { act } from 'react';
import { TestId } from '../../dsh-core/src/constants/testId.ts';

// Очередь живёт дольше React-корня. Закрываем сообщения теста до размонтирования владельца.
export function dismissNotifications(): void {
    for (let count = 0; count < 10; count++) {
        const close = document.querySelector<HTMLButtonElement>(`aside[data-queued] button[data-testid="${TestId.Common.IconButton}"]`);
        if (!close) return;
        act(() => close.click());
    }
    throw new Error('Could not dismiss Logger notifications');
}
