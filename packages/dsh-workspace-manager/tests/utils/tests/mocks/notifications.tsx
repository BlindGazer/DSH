import { NotificationHost } from '@kalex/dsh-core';
import { fireEvent, render, screen } from '@testing-library/react';

export function mountNotifications() {
    const view = render(<NotificationHost locale="en" theme="dark" />);
    // Vitest переиспользует документ между тестами, а очередь живет дольше одного клиента.
    for (let dismiss = screen.queryByRole('button', { name: 'Dismiss notification' }); dismiss; dismiss = screen.queryByRole('button', { name: 'Dismiss notification' })) {
        fireEvent.click(dismiss);
    }
    return view;
}
