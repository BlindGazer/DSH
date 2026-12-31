// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationSession, type QueueView } from '../src/components/Notification/notificationQueue.ts';
import { Modal, NotificationHost, type NotificationInput, publishNotification } from '../src/index.ts';
import { advanceTime, card, copy, dismiss, installTestClock, more, mountNotifications, queued } from './notification-fixture.ts';

const info: NotificationInput = { severity: 'info', source: 'OpenAI Hub', message: { en: 'Home: no reset.', ru: 'Home: сброс не нужен.' } };
const error: NotificationInput = { severity: 'error', source: 'Workspace Manager', message: 'Could not open VS Code.' };
let fixture: ReturnType<typeof mountNotifications>;

beforeEach(() => {
    installTestClock();
    fixture = mountNotifications();
    return fixture.cleanup;
});

function show(...items: NotificationInput[]) {
    act(() => {
        fixture.root.render(<NotificationHost locale="en" theme="light" />);
        items.forEach(publishNotification);
    });
}

function tick(ms: number) {
    advanceTime(ms);
    return fixture.container.querySelector<HTMLElement>(queued)?.dataset.severity;
}

function visibility(hidden: boolean) {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
}

// Прежняя сборка v1 не знает о часах. После передачи владельца она только снимает pending и вызывает complete.
function legacyRequest(source: string, severity: NotificationInput['severity'], rotatedHosts?: Map<symbol, () => void>) {
    const text = { en: 'Original', ru: 'Исходный текст' };
    const entry = { id: 1, severity, source: { en: source, ru: source }, title: { en: '', ru: '' }, message: text };
    const other: QueueView['entries'][number] = { ...entry, id: 2, severity: 'error', message: { en: 'Next', ru: 'Другое' } };
    const view: QueueView = { entries: rotatedHosts ? [other, entry] : [entry], dialogs: [] };
    const request: { pending: boolean; complete?: (result: string | null) => void } = { pending: true };
    const key = Symbol.for('@kalex/dsh-core/notification-queue/v1');
    Object.defineProperty(document, key, {
        configurable: true,
        value: { view, nextId: view.entries.length + 1, hosts: rotatedHosts ?? new Map(), copies: new WeakMap([[entry, request]]) }
    });
    return (success: boolean) =>
        act(() => {
            request.pending = false;
            request.complete?.(success ? text.en : null);
        });
}

describe('NotificationHost visible time', () => {
    it.each([
        ['success', 5000],
        ['info', 5000],
        ['warning', 10000],
        ['error', 10000]
    ] as const)('expires %s only after %i visible milliseconds, including duplicate publication', (severity, duration) => {
        const item = { ...info, severity };
        show(item);
        expect(tick(1500)).toBe(severity);
        act(() => publishNotification(item));
        expect(tick(duration - 1501)).toBe(severity);
        expect(tick(1)).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('charges only the visible entry, keeps the remainder on More and never restores a dismissed or expired entry', () => {
        const { element } = fixture;
        show(info, error, { ...info, severity: 'warning' });
        expect(tick(3200)).toBe('info');
        act(() => element(more).click());
        expect(element(more).textContent).toBe('More: 2');
        expect(tick(9999)).toBe('error');
        expect(tick(1)).toBe('warning');
        expect(element(more).textContent).toBe('More: 1');
        act(() => element(dismiss).click());
        expect(tick(1799)).toBe('info');
        expect(tick(1)).toBeUndefined();
        act(() => fixture.root.render(null));
        act(() => fixture.root.render(<NotificationHost locale="ru" theme="dark" />));
        expect(tick(0)).toBeUndefined();
    });

    it('ignores selection outside the message and clears the clock on unmount', () => {
        const { element, root } = fixture;
        show(info);
        tick(2400);
        act(() =>
            root.render(
                <>
                    <NotificationHost locale="ru" theme="dark" />
                    <p id="draft">Draft</p>
                </>
            )
        );
        document.getSelection()?.selectAllChildren(element('#draft'));
        document.dispatchEvent(new Event('selectionchange'));
        expect(tick(2599)).toBe('info');
        expect(tick(1)).toBeUndefined();
        expect(document.getSelection()?.toString()).toBe('Draft');
        act(() => publishNotification(info));
        expect(vi.getTimerCount()).toBe(1);
        act(() => root.render(null));
        visibility(true);
        visibility(false);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('resumes only after hover, focus, message selection and hidden tab pauses have all ended', () => {
        const { element } = fixture;
        visibility(true);
        show(info);
        expect(tick(20000)).toBe('info');
        visibility(false);
        tick(1700);
        element(queued).dispatchEvent(new Event('pointerenter'));
        expect(tick(7000)).toBe('info');
        act(() => element(copy).focus());
        element(queued).dispatchEvent(new Event('pointerleave'));
        act(() => element(dismiss).focus());
        expect(tick(7000)).toBe('info');
        document.getSelection()?.selectAllChildren(element(`${queued} p span`));
        document.dispatchEvent(new Event('selectionchange'));
        act(() => element(dismiss).blur());
        expect(document.getSelection()?.toString()).toBe('Home: no reset.');
        expect(tick(7000)).toBe('info');
        visibility(true);
        document.getSelection()?.removeAllRanges();
        document.dispatchEvent(new Event('selectionchange'));
        expect(tick(7000)).toBe('info');
        visibility(false);
        expect(tick(3299)).toBe('info');
        expect(tick(1)).toBeUndefined();
    });

    it('keeps one clock through independent owners, translation, unmount and dialog entry without taking editor focus', async () => {
        vi.resetModules();
        const other = await import('../src/index.ts');
        expect(other.NotificationHost).not.toBe(NotificationHost);
        const { element, root } = fixture;
        const render = (first: boolean, dialog: boolean) =>
            act(() =>
                root.render(
                    <StrictMode>
                        {first && <NotificationHost locale="ru" theme="dark" />}
                        <other.NotificationHost locale="en" theme="light" />
                        <Modal open={dialog} onClose={() => undefined}>
                            <input defaultValue="Draft" />
                        </Modal>
                    </StrictMode>
                )
            );
        publishNotification(info);
        tick(6000);
        render(true, false);
        expect(element(`${queued} p`).textContent).toBe('Home: сброс не нужен.');
        tick(1500);
        render(false, false);
        expect(element(`${queued} p`).textContent).toBe('Home: no reset.');
        tick(1000);
        act(() => root.render(null));
        expect(vi.getTimerCount()).toBe(0);
        tick(20000);
        render(false, true);
        const editor = element(`${card} input`);
        expect(document.activeElement).toBe(editor);
        expect(tick(2499)).toBe('info');
        expect(tick(1)).toBeUndefined();
        expect(document.activeElement).toBe(editor);
        expect(editor).toHaveProperty('value', 'Draft');
    });

    it('pauses a pending copy across remount and resumes only the remainder on success', async () => {
        const pending = Promise.withResolvers<void>();
        vi.stubGlobal('navigator', { clipboard: { writeText: () => pending.promise } });
        show(info);
        tick(4500);
        act(() => fixture.element(copy).click());
        expect(tick(7000)).toBe('info');
        act(() => fixture.root.render(<NotificationHost key="other" locale="ru" theme="dark" />));
        expect(tick(7000)).toBe('info');
        await act(async () => pending.resolve());
        expect(tick(499)).toBe('info');
        expect(tick(1)).toBeUndefined();
    });

    it('keeps a refused entry manual after rotation and a successful retry, but times its identical replacement', async () => {
        const pending = Promise.withResolvers<void>();
        const writeText = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        const { element } = fixture;
        show(info, error);
        act(() => element(copy).click());
        act(() => element(more).click());
        await act(async () => pending.reject(new Error('denied')));
        expect(document.getSelection()?.toString()).toBe('');
        expect(tick(10000)).toBe('info');
        await act(async () => element(copy).click());
        expect(element(copy).getAttribute('aria-label')).toBe('Copied');
        expect(tick(30000)).toBe('info');
        act(() => element(dismiss).click());
        act(() => publishNotification(info));
        expect(tick(5000)).toBeUndefined();
    });

    it('starts the clock when a previous v1 owner completes a successful write without any new UI event', () => {
        const finish = legacyRequest('Hub', 'info');
        show();
        expect(tick(20000)).toBe('info');
        finish(true);
        expect(fixture.element(copy).getAttribute('aria-label')).toBe('Copied');
        expect(tick(4999)).toBe('info');
        expect(tick(1)).toBeUndefined();
    });

    it.each([false, true])('keeps old v1 refusals manual even after clearing selection (rotated: %s)', rotated => {
        const finish = legacyRequest('Hub', 'info');
        show(error);
        if (rotated) act(() => fixture.element(more).click());
        finish(false);
        expect(document.getSelection()?.toString()).toBe(rotated ? '' : 'Original');
        document.getSelection()?.removeAllRanges();
        document.dispatchEvent(new Event('selectionchange'));
        if (rotated) expect(tick(10000)).toBe('info');
        expect(tick(20000)).toBe('info');
    });

    it('keeps legacy Logger errors manual when the publisher predates explicit dismissal policy', () => {
        const finish = legacyRequest('Logger', 'error');
        show();
        finish(true);
        visibility(true);
        visibility(false);
        expect(tick(60000)).toBe('error');
    });

    it('retains a refusal if the current owner only implements the old v1 feedback callback', async () => {
        const pending = Promise.withResolvers<void>();
        vi.stubGlobal('navigator', { clipboard: { writeText: () => pending.promise } });
        show(info);
        tick(2500);
        act(() => fixture.element(copy).click());
        act(() => fixture.root.render(null));
        const current = notificationSession(document, 1);
        if (!current) throw new Error('Missing v1 copy session');
        const feedback = vi.fn();
        current.session.complete = feedback;
        await act(async () => pending.reject(new Error('denied')));
        expect(feedback).toHaveBeenCalledExactlyOnceWith(null);
        delete current.session.complete;
        show();
        expect(tick(30000)).toBe('info');
    });

    it('respects publisher policy independently of translated display names', () => {
        const logger = { ...error, source: { en: 'Diagnostic log', ru: 'Журнал' }, manualDismiss: true };
        show(logger, { ...error, source: 'Logger', severity: 'warning' }, { ...error, source: 'Logger' });
        expect(tick(60000)).toBe('error');
        expect(fixture.element(more).textContent).toBe('More: 2');
        act(() => fixture.element(dismiss).click());
        expect(tick(9999)).toBe('warning');
        expect(tick(1)).toBe('error');
        expect(tick(10000)).toBeUndefined();
    });

    it.each(['pointerup', 'pointercancel', 'blur'])('expires on time without collapsing the active dialog row before %s', end => {
        const { element, root, container } = fixture;
        act(() =>
            root.render(
                <>
                    <NotificationHost locale="en" theme="light" />
                    <Modal open onClose={() => undefined}>
                        <button type="button">Save</button>
                    </Modal>
                </>
            )
        );
        act(() => publishNotification(info));
        const dock = element(`${card} + div`);
        const height = () => dock.style.getPropertyValue('--dsh-notice-height');
        vi.spyOn(element(queued), 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 548, 408, 76));
        window.dispatchEvent(new Event('resize'));
        expect(tick(4950)).toBe('info');
        element(`${card} button`).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerId: 3 }));
        expect(tick(50)).toBeUndefined();
        expect(container.querySelector(queued)).toBeNull();
        expect(height()).toBe('76px');
        window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 4 }));
        expect(height()).toBe('76px');
        window.dispatchEvent(end === 'blur' ? new Event('blur') : new PointerEvent(end, { pointerId: 3 }));
        expect(height()).toBe('');
    });

    it('commits only the latest page reserve if the message and owner change during a press', () => {
        const { element, root, container } = fixture;
        const space = () => container.ownerDocument.documentElement.style.getPropertyValue('--dsh-notice-space');
        const resize = (height: number) => {
            vi.spyOn(element(queued), 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 624 - height, 408, height));
            window.dispatchEvent(new Event('resize'));
        };
        show(info, error);
        resize(76);
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerId: 7 }));
        try {
            expect(tick(5000)).toBe('error');
            resize(95);
            act(() => root.render(<NotificationHost key="other" locale="ru" theme="dark" />));
            resize(114);
            expect(space()).toBe('104px');
        } finally {
            window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7 }));
        }
        expect(space()).toBe('142px');
        expect(tick(10000)).toBeUndefined();
        expect(space()).toBe('');
    });

    it.each([false, true])('keeps refusal for a request rotated by the old v1 owner before handoff (standby: %s)', standby => {
        const hosts = new Map<symbol, () => void>();
        const previous = Symbol();
        if (standby) hosts.set(previous, vi.fn());
        const finish = legacyRequest('Hub', 'info', hosts);
        show();
        if (standby) {
            expect(tick(0)).toBeUndefined();
            hosts.delete(previous);
            act(() => hosts.values().next().value?.());
        }
        expect(tick(9999)).toBe('error');
        finish(false);
        expect(document.getSelection()?.toString()).toBe('');
        expect(tick(1)).toBe('info');
        expect(tick(60000)).toBe('info');
        act(() => fixture.element(dismiss).click());
        expect(tick(0)).toBeUndefined();
    });

    it('keeps normal timing for a successful v1 request already in the tail at handoff', () => {
        const finish = legacyRequest('Hub', 'info', new Map());
        show();
        finish(true);
        expect(tick(10000)).toBe('info');
        expect(tick(4999)).toBe('info');
        expect(tick(1)).toBeUndefined();
    });
});
