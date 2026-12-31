import { onTestFinished, vi } from 'vitest';

// В jsdom нет раскладки. На экране 420x640 над карточкой видны верхние 16 px кнопки.
export function mockNoticeOverlap(notice: Element, ...buttons: HTMLElement[]) {
    const box = new DOMRect(16, 529, 388, 95);
    const scroll = vi.fn();
    const doc = notice.ownerDocument;
    const hit = Object.getOwnPropertyDescriptor(doc, 'elementFromPoint');
    Object.defineProperty(doc, 'elementFromPoint', {
        configurable: true,
        value: (_x: number, y: number) => (y >= box.top ? notice : doc.activeElement)
    });
    onTestFinished(() => {
        if (hit) Object.defineProperty(doc, 'elementFromPoint', hit);
        else Reflect.deleteProperty(doc, 'elementFromPoint');
    });
    notice.getBoundingClientRect = () => box;
    for (const button of buttons) {
        button.getBoundingClientRect = () => new DOMRect(40, 513, 180, 32);
        button.scrollIntoView = scroll;
    }
    return scroll;
}

// Имитируем :active до отпускания кнопки. Сами события фокуса и изменения размера проходят через рабочие обработчики.
export function focusWhilePressed(button: HTMLElement) {
    const matches = button.matches.bind(button);
    const active = vi.spyOn(button, 'matches').mockImplementation(selector => selector === ':active' || matches(selector));
    try {
        button.focus();
        window.dispatchEvent(new Event('resize'));
    } finally {
        active.mockRestore();
    }
}
