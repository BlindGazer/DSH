import type { DshLocalizedClientContext, DshLocalizedSlotProps } from '../../models/DshLocalization.ts';
import { withDshTheme } from '../withDshTheme.tsx';
import { NotificationHost } from './NotificationHost.tsx';

/** Оболочка обновляет локализованный слот при смене языка без отдельной подписки клиента. */
export function registerNotificationHost(ctx: DshLocalizedClientContext, namespace: string, id: string): () => void {
    return ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register(
            { name: 'shell.overlay', id, locale: namespace },
            withDshTheme<DshLocalizedSlotProps>(() => <NotificationHost locale={ctx.locale.getSnapshot().active} />)
        )
    );
}
