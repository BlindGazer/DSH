import { proxyStore } from '../src/client/app/proxyStore.ts';

// Vitest может выполнять несколько файлов в одном окружении. Само размонтирование
// не сбрасывает черновик и очередь: в DSH они должны переживать смену страницы.
export function isolateProxyEditor() {
    const initial = proxyStore.snapshot;
    const key = Symbol.for('@kalex/dsh-core/notification-queue/v1');
    const previous = Object.getOwnPropertyDescriptor(document, key);
    Reflect.deleteProperty(document, key);
    return () => {
        proxyStore.cancelRefresh();
        proxyStore.publish(initial);
        if (previous) Object.defineProperty(document, key, previous);
        else Reflect.deleteProperty(document, key);
    };
}
