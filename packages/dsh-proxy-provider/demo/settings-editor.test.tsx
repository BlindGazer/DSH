// @vitest-environment jsdom
import { TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { ProxyTestId } from '../src/shared/constants/testId.ts';
import {
    backend,
    button,
    byId,
    calls,
    click,
    editor,
    enter,
    get,
    host,
    input,
    prompt,
    root,
    setupSettingsEditor
} from '../test/fixtures/settingsEditor.ts';
import { ProxyDemo } from './src/ProxyDemo.tsx';

setupSettingsEditor();

async function renderDemo() {
    await act(() =>
        root.render(
            <DemoShell title="Proxy Provider">
                {({ locale, theme }) => <ProxyDemo locale={locale} theme={theme} backend={backend} />}
            </DemoShell>
        )
    );
}

it.each([ProxyTestId.providerCard('deepseek-account'), ProxyTestId.FooterBar])(
    'recovers the demo draft from %s after leaving the page',
    async entry => {
        await renderDemo();
        await click('Изменить');
        await enter(input(), 'In progress');
        await click('Карточки провайдеров');
        expect(host.querySelector(byId(ProxyTestId.Form))).toBeNull();
        await click('Настройки прокси', get(byId(entry)));
        expect(prompt().textContent).toContain('In progress');
        await click('Остаться', prompt());
        expect(input().value).toBe('In progress');
        await click('Сохранить');
        await act(() => get(byId(TestId.Common.ModalClose)).click());
        await click('Страница плагина');
        expect(get('[data-profile=studio]').textContent).toContain('In progress');
        expect(calls('config')).toHaveLength(1);
    }
);

it('offers a retry for a failed settings load in the demo', async () => {
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Settings load failure', document);
    expect(get('[role=alert]').textContent).toContain('Failed to load proxy settings');
    await click('Retry');
    expect(get('[data-profile=studio]').textContent).toContain('Studio EU');
});

it('ignores a delayed demo import when access is revoked during reading and restored before completion', async () => {
    vi.useFakeTimers();
    try {
        await renderDemo();
        await click('EN');
        await click('Default view');
        await click('Revoke access during import', document);
        await click('Edit');
        await enter(input(), 'Saved');
        await click('Save');
        await click('Import');
        expect(get('[role=alert]').textContent).toContain('Only the DSH owner');
        await click('Retry');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1600);
        });
        expect(get('[data-profile=studio]').textContent).toContain('Saved');
        expect(host.textContent).toContain('3 of 45');
        expect(calls('import')).toHaveLength(0);
    } finally {
        vi.useRealTimers();
    }
});

it.each([
    ['TCP failure', 'Could not connect to the proxy over TCP'],
    ['TLS failure', 'SSL / TLS certificate error'],
    ['Proxy refusal (407)', 'Proxy authentication required (407)']
])('simulates %s once in the demo and preserves the profile draft', async (failure, message) => {
    await renderDemo();
    await click('EN');
    await click('Edit');
    await enter(input(), 'Draft');
    await click(failure);
    await click('Test connection');
    expect(editor().textContent).toContain(message);
    await click('Test connection');
    expect(editor().textContent).toContain('HTTP response: 200');
    expect(input().value).toBe('Draft');
    await enter(input('input[type=url]'), 'invalid');
    await click('Test connection');
    expect(input('input[type=url]').closest('label')?.textContent).toContain('Enter a valid HTTP or HTTPS test URL.');
});

it('shows the demo password error inline and the transfer failure in the queue without closing the dialog', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderDemo();
    await click('EN');
    await click('Wrong import password');
    await click('Import');
    await enter(get('input[type=password]'), 'synthetic');
    await click('Decrypt & Import');
    expect(get('input[type=password]').closest('label')?.textContent).toContain('Invalid password');
    expect(host.querySelector('aside')).toBeNull();
    await click('Cancel');
    await click('Import or export failure');
    await click('Export');
    await click('Download Export');
    expect(get('aside').textContent).toContain('Failed to export proxy configuration');
    await click('Download Export');
    expect(host.querySelector('[role=dialog]')).toBeNull();
});

it('runs the real demo with synthetic state, one localized notification, width, theme, models and card navigation', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    await renderDemo();
    expect(host.textContent).toContain('3 из 45');
    expect(host.querySelector('input[type=file]')).toBeNull();
    await click('Изменить');
    await enter(input(), 'Example edit');
    await click('360 px');
    await click('Светлая тема');
    await click('EN');
    expect(get('main').dataset.width).toBe('360');
    expect(get('main').dataset.theme).toBe('light');
    expect(input().value).toBe('Example edit');
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    await click('No available models');
    expect(host.textContent).toContain('0 of 45');
    await click('Catalog failure');
    expect(host.textContent).toContain('Model catalog unavailable');
    expect(host.textContent).toContain('45 of 45');
    await click('Refresh catalog');
    expect(host.textContent).toContain('3 of 45');
    expect(host.textContent).not.toContain('Model catalog unavailable');
    expect(input().value).toBe('Example edit');
    expect(report).toHaveBeenCalledOnce();
    report.mockClear();
    await click('Models');
    expect(get('h2', prompt()).textContent).toBe('Unsaved changes');
    expect(document.activeElement === button('Stay', prompt())).toBe(true);
    await act(() => button('Discard', prompt()).focus());
    await click('RU');
    expect(document.activeElement === button('Отбросить', prompt())).toBe(true);
    await click('EN');
    await click('Stay', prompt());
    expect(input().value).toBe('Example edit');
    await click('Save failure');
    await click('Save');
    expect(get('aside').textContent).toContain('Failed to save proxy configuration');
    expect(editor().textContent).not.toContain('Failed to save proxy configuration');
    expect(input().value).toBe('Example edit');
    await click('Dismiss notification', get('aside'));
    expect(host.querySelector('aside')).toBeNull();
    await click('Save');
    expect(host.querySelectorAll('aside[data-queued]')).toHaveLength(1);
    expect(report).toHaveBeenCalledExactlyOnceWith('Proxy Provider: request failed', {
        event: 'proxy_request_failed',
        operation: 'config',
        errorCode: 'write_unconfirmed'
    });
    expect(get('aside').textContent).toContain('Profile saved.');
    expect(get('aside').textContent).not.toContain('Example edit');
    await click('RU');
    expect(get('aside').textContent).toContain('Профиль сохранён.');
    await click('Модели');
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    expect(get(byId(TestId.Common.ModalBackdrop)).querySelectorAll('aside')).toHaveLength(1);
    await act(() => get(byId(TestId.Common.ModalClose)).click());
    await click('Настройки прокси', get(byId(ProxyTestId.providerCard('openai-hub'))));
    expect(get(byId(ProxyTestId.Form)).textContent).toContain('Example edit');
    await act(() => get(byId(TestId.Common.ModalClose)).click());
    await click('Страница плагина');
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    expect(network).not.toHaveBeenCalled();
});
