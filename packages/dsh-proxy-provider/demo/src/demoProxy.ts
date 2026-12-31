import type { DshLocaleCode, DshTranslate } from '@kalex/dsh-core';
import { proxyStore } from '../../src/client/app/proxyStore.ts';
import { proxyDictionaries } from '../../src/shared/constants/localizations/ProxyLocalization.ts';
import { createDemoBackend } from '../../test/fixtures/demoBackend.ts';

// Обе демостраницы подключают один и тот же набор профилей до первого рендера.
export function startDemoProxy() {
    const backend = createDemoBackend();
    proxyStore.request = backend.request;
    backend.show();
    return backend;
}

export function proxyTranslator(locale: DshLocaleCode): DshTranslate {
    const dictionary: Readonly<Record<string, string>> = proxyDictionaries[locale];
    return (key, params) => (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (part, k: string) => String(params?.[k] ?? part));
}
