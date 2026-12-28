// Только у владельца очереди и только на странице. У диалога есть своё место для карточки.
export function positionNotification(notice: HTMLElement | null) {
    const view = notice?.ownerDocument.defaultView;
    if (!notice || !view) return;

    const update = () => {
        const target = notice.ownerDocument.activeElement;
        if (!target || target === notice.ownerDocument.body || notice.contains(target)) return;
        const field = target.getBoundingClientRect();
        const box = notice.getBoundingClientRect();
        // Сравниваем с обычной нижней позицией даже после переноса наверх.
        const bottom = notice.hasAttribute('data-top') ? view.innerHeight - box.top : box.bottom;
        const ring = 4;
        const overlaps =
            field.right + ring > box.left &&
            field.left - ring < box.right &&
            field.bottom + ring > bottom - box.height &&
            field.top - ring < bottom;
        notice.toggleAttribute('data-top', overlaps && field.top > view.innerHeight - field.bottom);
    };

    const resize = view.ResizeObserver && new view.ResizeObserver(update);
    resize?.observe(notice);
    view.addEventListener('focusin', update, true);
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update, true);
    update();
    return () => {
        resize?.disconnect();
        view.removeEventListener('focusin', update, true);
        view.removeEventListener('resize', update);
        view.removeEventListener('scroll', update, true);
    };
}
