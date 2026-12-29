import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, vi } from 'vitest';
import { proxyStore } from '../../src/client/app/proxyStore.ts';
import { ProxyTestId } from '../../src/shared/constants/testId.ts';
import { isolateProxyEditor } from '../isolateProxyEditor.ts';
import { createDemoBackend } from './demoBackend.ts';

export let root: Root;
export let host: HTMLDivElement;
export let backend: ReturnType<typeof createDemoBackend>;
export const request = vi.fn(proxyStore.request);
export const calls = (action: string) => request.mock.calls.filter(([url]) => url.endsWith(`/${action}`));
export const byId = (id: string) => `[data-testid="${id}"]`;
export function get(selector: string, scope: ParentNode = host) {
    const element = scope.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    return element;
}
export function button(label: string, scope: ParentNode = host) {
    const element = Array.from(scope.querySelectorAll('button')).find(
        b => b.textContent?.trim() === label || b.getAttribute('aria-label') === label
    );
    if (!element) throw new Error(`Missing button ${label}`);
    return element;
}
export const click = async (label: string, scope?: ParentNode) => act(async () => button(label, scope).click());
export const prompt = () => {
    const card = get(byId(ProxyTestId.DraftPrompt)).closest<HTMLElement>(byId(TestId.Common.ModalCard));
    if (!card) throw new Error('Missing draft prompt');
    return card;
};
export const editor = () => get(byId(ProxyTestId.Editor));
export const input = (selector = 'input') => get(selector, editor()) as HTMLInputElement;
export const enter = async (field: HTMLElement, value: string) =>
    act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });

export function setupSettingsEditor() {
    beforeEach(isolateProxyEditor);
    beforeEach(() => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        backend = createDemoBackend();
        backend.show();
        request.mockReset().mockImplementation(backend.request);
        vi.spyOn(proxyStore, 'request').mockImplementation(request);
    });
    afterEach(async () => {
        await act(() => root.unmount());
        host.remove();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });
}
