// Положение карточки задаёт CSS. Под неё отводим место только на текущей поверхности.
export function positionNotification(notice: HTMLElement | null) {
    const view = notice?.ownerDocument.defaultView;
    if (!notice || !view) return;
    const doc = notice.ownerDocument;
    const dock = notice.hasAttribute('data-inline') ? notice.parentElement : null;
    const root = dock ?? doc.documentElement;
    const property = dock ? '--dsh-notice-height' : '--dsh-notice-space';

    const reveal = (event?: Event) => {
        const target = doc.activeElement;
        if (!target || target === doc.body || notice.contains(target)) return;
        const field = target.getBoundingClientRect();
        const box = notice.getBoundingClientRect();
        // После переноса строк поле может оказаться даже ниже окна, а не только под карточкой.
        const gap = 8;
        const aboveNotice = field.right > box.left - gap && field.left < box.right + gap;
        const bottom = aboveNotice ? box.top - gap : view.innerHeight;
        if (!box.height || (field.bottom <= bottom && Math.ceil(field.top) >= 0)) return;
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
        root.style.setProperty(property, `${dock ? height : height + 28}px`);
        if (!dock) reveal();
    };

    const resize = view.ResizeObserver && new view.ResizeObserver(update);
    resize?.observe(notice);
    if (!dock) view.addEventListener('focusin', reveal, true);
    view.addEventListener('resize', update);
    update();
    return () => {
        resize?.disconnect();
        root.style.removeProperty(property);
        view.removeEventListener('click', reveal, true);
        view.removeEventListener('focusin', reveal, true);
        view.removeEventListener('resize', update);
    };
}
