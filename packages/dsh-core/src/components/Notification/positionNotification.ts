// На время нажатия меняется сама карточка, но не место под ней. Последний размер хранит поверхность:
// между нажатием и отпусканием владелец может смениться или уведомления могут закончиться.
const pendingSpace = 'data-dsh-notice-pending';

// После закрытия диалога инициатор сообщения исчезает. Запоминаем доступный элемент уже на странице.
const pageFocus = new WeakMap<Element, WeakRef<HTMLElement>>();

export function notificationReturnTarget(notice: Element) {
    const target = pageFocus.get(notice)?.deref();
    return target?.isConnected && !target.matches(':disabled') ? target : undefined;
}

function holdSpace(root: HTMLElement, property: string, pointerId: number) {
    const view = root.ownerDocument.defaultView;
    if (!view || root.hasAttribute(pendingSpace)) return;
    root.setAttribute(pendingSpace, root.style.getPropertyValue(property));
    const listeners = new view.AbortController();
    const release = (event: PointerEvent | Event) => {
        if ('pointerId' in event && event.pointerId !== pointerId) return;
        listeners.abort();
        root.style.setProperty(property, root.getAttribute(pendingSpace));
        root.removeAttribute(pendingSpace);
    };
    const { signal } = listeners;
    view.addEventListener('pointerup', release, { capture: true, signal });
    view.addEventListener('pointercancel', release, { capture: true, signal });
    view.addEventListener('blur', release, { signal });
}

// Положение карточки задаёт CSS. Под неё отводим место только на текущей поверхности.
export function positionNotification(notice: HTMLElement | null, dialogCard?: HTMLElement) {
    const view = notice?.ownerDocument.defaultView;
    if (!notice || !view) return;
    const doc = notice.ownerDocument;
    const dock = notice.hasAttribute('data-inline') ? notice.parentElement : null;
    const root = dock ?? doc.documentElement;
    const property = dock ? '--dsh-notice-height' : '--dsh-notice-space';
    const press = (event: PointerEvent) => {
        if (event.isPrimary && event.button === 0 && !event.composedPath().includes(notice)) holdSpace(root, property, event.pointerId);
    };
    const reserve = (value: string) => {
        if (root.hasAttribute(pendingSpace)) root.setAttribute(pendingSpace, value);
        else root.style.setProperty(property, value);
    };

    const reveal = (event?: Event) => {
        const target = doc.activeElement;
        if (!target || target === doc.body || notice.contains(target)) return;
        if (dock && (!dialogCard?.contains(target) || target === dialogCard)) return;
        if (!dock && target instanceof HTMLElement) pageFocus.set(notice, new WeakRef(target));
        const field = target.getBoundingClientRect();
        if (dialogCard) {
            // Место под сообщение уменьшает всё окно, даже если поле находится левее карточки.
            const bounds = dialogCard.getBoundingClientRect();
            if (!bounds.height || (field.top >= bounds.top && field.bottom <= bounds.bottom)) return;
        } else {
            const box = notice.getBoundingClientRect();
            // После переноса строк поле может оказаться даже ниже окна, а не только под карточкой.
            const gap = 8;
            const aboveNotice = field.right > box.left - gap && field.left < box.right + gap;
            const bottom = aboveNotice ? box.top - gap : view.innerHeight;
            if (!box.height || (field.bottom <= bottom && Math.ceil(field.top) >= 0)) return;
        }
        // Не сдвигаем нажатую кнопку между pointerdown и pointerup: иначе click получит фон.
        if (event?.type !== 'click' && target.matches(':active')) {
            view.addEventListener('click', reveal, { capture: true, once: true });
            return;
        }
        target.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    };
    const update = () => {
        // CSS не может передать высоту фиксированного узла в сетку родителя и соседние области прокрутки.
        const height = Math.ceil(notice.getBoundingClientRect().height);
        reserve(`${dock ? height : height + 28}px`);
        reveal();
    };

    const resize = view.ResizeObserver && new view.ResizeObserver(update);
    resize?.observe(notice);
    view.addEventListener('pointerdown', press, true);
    view.addEventListener('focusin', reveal, true);
    view.addEventListener('resize', update);
    update();
    return () => {
        resize?.disconnect();
        reserve('');
        view.removeEventListener('pointerdown', press, true);
        view.removeEventListener('click', reveal, true);
        view.removeEventListener('focusin', reveal, true);
        view.removeEventListener('resize', update);
    };
}
