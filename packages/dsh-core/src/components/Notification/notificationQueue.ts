import type { DshLocaleCode } from '../../models/DshContext.ts';
import type { NotificationProps } from './Notification.tsx';

type Translations = Readonly<Record<DshLocaleCode, string>>;
type NotificationText = string | Translations | ((locale: DshLocaleCode) => string);

/** Только безопасные подписи операции, без черновиков, ключей и ответов сервера. */
export interface NotificationInput {
    readonly source: NotificationText;
    readonly severity: NotificationProps['severity'];
    readonly title: NotificationText;
    readonly message: NotificationText;
}

interface Entry {
    readonly id: number;
    readonly source: Translations;
    readonly severity: NotificationProps['severity'];
    readonly title: Translations;
    readonly message: Translations;
}

interface Dialog {
    readonly card: HTMLElement;
    readonly dock: HTMLElement;
    readonly opener: HTMLElement | undefined;
}

export interface QueueView {
    readonly entries: readonly Entry[];
    readonly dialogs: readonly Dialog[];
}

// У каждой клиентской сборки свой Core. В документе нет React-узлов или ссылок на переводчики плагинов.
const queueKey = Symbol.for('@kalex/dsh-core/notification-queue/v1');
interface Queue {
    readonly hosts: Map<symbol, () => void>;
    nextId: number;
    view: QueueView;
}

interface QueueDocument extends Document {
    [queueKey]?: Queue;
}

function queueFor(doc: QueueDocument): Queue {
    doc[queueKey] ??= { hosts: new Map(), nextId: 1, view: { entries: [], dialogs: [] } };
    return doc[queueKey];
}

function update(queue: Queue, change: Partial<QueueView>): void {
    queue.view = { ...queue.view, ...change };
    queue.hosts.values().next().value?.();
}

function translations(text: NotificationText): Translations | undefined {
    if (typeof text === 'string') return { ru: text, en: text };
    try {
        const ru = typeof text === 'function' ? text('ru') : text.ru;
        const en = typeof text === 'function' ? text('en') : text.en;
        return typeof ru === 'string' && typeof en === 'string' ? { ru, en } : undefined;
    } catch {
        // Сбой переводчика не должен менять результат операции или раскрывать подробности исключения.
        return undefined;
    }
}

function sameText(a: Translations, b: Translations): boolean {
    return a.ru === b.ru && a.en === b.en;
}

/** Переводы сохраняются сразу: сообщение переживает выгрузку исходного клиента. */
export function publishNotification(input: NotificationInput): void {
    if (typeof document === 'undefined') return;
    const { severity } = input;
    const source = translations(input.source);
    const title = translations(input.title);
    const message = translations(input.message);
    if (!source || !title || !message) return;
    const queue = queueFor(document);
    const { entries } = queue.view;
    if (
        entries.some(
            item =>
                item.severity === severity &&
                sameText(item.source, source) &&
                sameText(item.title, title) &&
                sameText(item.message, message)
        )
    )
        return;
    const id = queue.nextId++;
    update(queue, { entries: [...entries, { id, source, severity, title, message }] });
}

export function advanceNotification(current: Entry, keep: boolean): void {
    const queue = queueFor(document);
    const [first, ...rest] = queue.view.entries;
    if (first !== current) return;
    if (!keep && !rest.length) queue.view.dialogs.at(-1)?.card.focus({ preventScroll: true });
    update(queue, { entries: keep ? [...rest, current] : rest });
}

export function createNotificationClient() {
    const id = Symbol();
    return {
        subscribe(notify: () => void) {
            const { hosts } = queueFor(document);
            hosts.set(id, notify);
            return () => {
                const active = hosts.keys().next().value === id;
                hosts.delete(id);
                if (active) hosts.values().next().value?.();
            };
        },
        snapshot(): QueueView | undefined {
            const queue = (document as QueueDocument)[queueKey];
            return queue?.hosts.keys().next().value === id ? queue.view : undefined;
        }
    };
}

export function attachDialog(card: HTMLElement, dock: HTMLElement) {
    const queue = queueFor(card.ownerDocument);
    const focus = card.ownerDocument.activeElement;
    const opener = focus instanceof HTMLElement ? focus : undefined;
    update(queue, { dialogs: [...queue.view.dialogs, { card, dock, opener }] });
    return {
        isActive: () => queue.view.dialogs.at(-1)?.card === card,
        detach() {
            const dialogs = [...queue.view.dialogs];
            const index = dialogs.findIndex(item => item.card === card);
            if (index < 0) return;
            const [removed] = dialogs.splice(index, 1);
            const child = dialogs[index];
            // При одновременном закрытии редактора и подтверждения React может первым снять родителя.
            if (child) dialogs[index] = { ...child, opener: removed?.opener };
            update(queue, { dialogs });
            if (child) return;
            const target = removed?.opener;
            if (target?.isConnected && !target.matches(':disabled') && target !== card.ownerDocument.body) target.focus();
            else dialogs.at(-1)?.card.focus();
        }
    };
}
