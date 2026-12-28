// @vitest-environment jsdom
import type { DshTranslate } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { ModelsFooterProxyEntry } from '../src/client/features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { proxyDictionaries } from '../src/shared/constants/localizations/ProxyLocalization.ts';

it('does not display fragments of malformed import files', async () => {
    const previous = proxyStore.snapshot;
    const host = document.createElement('div');
    const root = createRoot(host);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const refresh = vi.spyOn(proxyStore, 'refresh').mockResolvedValue(undefined);
    try {
        proxyStore.publish({ modalOpen: 'models', loading: false });
        await act(async () => root.render(<ModelsFooterProxyEntry t={key => key} active="en" />));
        const input = host.querySelector('input[type=file]');
        if (!input) throw new Error('Missing import control');
        Object.defineProperty(input, 'files', { value: [{ text: async () => 'private-fragment' }] });
        await act(async () => {
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(host.textContent).not.toContain('private-fragment');
        expect(host.textContent).toContain('Invalid JSON file for proxy settings import');
        await act(() => proxyStore.publish({ error: 'proxyOwnerRequired' }));
        expect(host.querySelector('[role=alert]')?.textContent).toBe('proxyOwnerRequired');
        expect(host.querySelector('input[type=file]')).toBeNull();
        expect(host.textContent).not.toContain('Add Profile');
    } finally {
        await act(() => root.unmount());
        proxyStore.publish(previous);
        refresh.mockRestore();
        vi.unstubAllGlobals();
    }
});

async function enterValue(input: HTMLInputElement, next: string): Promise<void> {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

it('retranslates an open editor and its visible connection failure without resetting inputs', async () => {
    const previous = proxyStore.snapshot;
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const refresh = vi.spyOn(proxyStore, 'refresh').mockResolvedValue(undefined);
    const probe = vi.spyOn(proxyStore, 'testConnection').mockResolvedValue({
        ok: false,
        tcpOk: true,
        httpOk: false,
        status: 407,
        failureReason: 'testProxyAuthRequired',
        tcpLatencyMs: 1234
    });
    const render = (active: 'en' | 'ru') => {
        const dictionary: Readonly<Record<string, string>> = proxyDictionaries[active];
        const t: DshTranslate = (key, params) =>
            (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) => String(params?.[name] ?? match));
        return act(async () => root.render(<ModelsFooterProxyEntry t={t} active={active} />));
    };
    const button = (label: string) => {
        const match = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === label);
        if (!match) throw new Error(`Missing button: ${label}`);
        return match;
    };
    const labelledField = (name: string) => {
        const label = Array.from(host.querySelectorAll('label')).find(node => node.textContent?.trim() === name);
        if (!(label?.control instanceof HTMLInputElement)) throw new Error(`Missing input with label: ${name}`);
        return label.control;
    };
    try {
        proxyStore.publish({
            config: {
                ...previous.config,
                profiles: Array.from({ length: 1234 }, (_, i) => ({
                    id: `proxy-${i}`,
                    name: `Proxy ${i}`,
                    protocol: 'http',
                    host: 'example.test',
                    port: 8080,
                    auth: { enabled: false, hasCredentials: false, usernameMask: '' },
                    ignoreSslErrors: false
                })),
                providerBindings: { example: 'proxy-0' }
            },
            modalOpen: false,
            loading: false
        });
        await render('en');
        expect(host.textContent).toContain('1,234 profile(s); 1 proxied provider(s)');
        await act(() => button('Proxy settings').click());
        await act(() => button('Add profile').click());
        const input = labelledField('Profile name');
        const url = labelledField('Test URL');
        await enterValue(input, 'Unsaved proxy');
        await enterValue(labelledField('Proxy host'), 'proxy.test');
        await enterValue(labelledField('Port (1–65535)'), '8080');
        await enterValue(url, 'https://target.test/custom-probe');
        await act(async () => button('Test connection').click());
        expect(host.textContent).toContain(
            'Proxy authentication required (407): check the username and password. (TCP connected in 1,234 ms, HTTP stage failed)'
        );
        expect(probe).toHaveBeenCalledWith(expect.objectContaining({ host: 'proxy.test', port: 8080 }), 'https://target.test/custom-probe');

        const calls = refresh.mock.calls.length;
        await render('ru');
        expect(host.textContent).toContain('Профилей: 1\u00a0234; провайдеров через прокси: 1');
        expect(host.textContent).toContain('Новый профиль');
        expect(host.textContent).toContain(
            'Требуется аутентификация прокси (407): проверьте имя пользователя и пароль. (TCP подключен за 1\u00a0234 мс, этап HTTP завершился ошибкой)'
        );
        expect(host.textContent).not.toContain('Proxy authentication required');
        expect(labelledField('Название профиля')).toBe(input);
        expect(input.value).toBe('Unsaved proxy');
        expect(labelledField('Тестовый URL')).toBe(url);
        expect(url.value).toBe('https://target.test/custom-probe');
        await render('en');
        expect(host.textContent).toContain('Proxy authentication required (407)');
        expect(labelledField('Test URL')).toBe(url);
        expect(url.value).toBe('https://target.test/custom-probe');
        expect(probe).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(calls);
    } finally {
        await act(() => root.unmount());
        proxyStore.publish(previous);
        host.remove();
        refresh.mockRestore();
        probe.mockRestore();
        vi.unstubAllGlobals();
    }
});
