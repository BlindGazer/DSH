// Клиентские проверки делят документ, но не очередь, подписчиков и состояние вкладки.
export function isolateHubDocument() {
    const queue = Symbol.for('@kalex/dsh-core/notification-queue/v1');
    const previous = Object.getOwnPropertyDescriptor(document, queue);
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    const modality = document.documentElement.getAttribute('data-input-modality');
    Reflect.deleteProperty(document, queue);
    return () => {
        if (previous) Object.defineProperty(document, queue, previous);
        else Reflect.deleteProperty(document, queue);
        if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
        else Reflect.deleteProperty(document, 'visibilityState');
        if (modality === null) document.documentElement.removeAttribute('data-input-modality');
        else document.documentElement.setAttribute('data-input-modality', modality);
    };
}
