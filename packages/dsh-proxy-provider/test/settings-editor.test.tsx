// @vitest-environment jsdom
import { type DshTranslate, TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { createDemoBackend, demoFiles, demoState, initialConfig } from '../demo/src/demoBackend.ts';
import { ProxyDemo } from '../demo/src/ProxyDemo.tsx';
import { available } from '../demo/src/providers.ts';
import * as notifications from '../src/client/app/proxyNotifications.ts';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { profileSession } from '../src/client/features/profiles/profileSession.ts';
import { ProviderCardProxyEntry } from '../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../src/client/features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsPage } from '../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { proxyDictionaries } from '../src/shared/constants/localizations/ProxyLocalization.ts';
import { ProxyTestId } from '../src/shared/constants/testId.ts';
import { isolateProxyEditor } from './isolateProxyEditor.ts';

const dict: Readonly<Record<string, string>> = proxyDictionaries.en;
const t: DshTranslate = (key, params) => (dict[key] ?? key).replace(/\{(\w+)\}/g, (part, k: string) => String(params?.[k] ?? part));
let root: Root;
let host: HTMLDivElement;
let backend: ReturnType<typeof createDemoBackend>;
const sample = vi.fn(demoFiles.sample ?? (async () => ''));
const download = vi.fn(demoFiles.download);
const files = { sample, download };
const request = vi.fn(proxyStore.request);
const calls = (action: string) => request.mock.calls.filter(([url]) => url.endsWith(`/${action}`));
const byId = (id: string) => `[data-testid="${id}"]`;
function get(selector: string, scope: ParentNode = host) {
    const element = scope.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    return element;
}
function button(label: string, scope: ParentNode = host) {
    const element = Array.from(scope.querySelectorAll('button')).find(
        b => b.textContent?.trim() === label || b.getAttribute('aria-label') === label
    );
    if (!element) throw new Error(`Missing button ${label}`);
    return element;
}
const click = async (label: string, scope?: ParentNode) => act(async () => button(label, scope).click());
const prompt = () => {
    const card = get(byId(ProxyTestId.DraftPrompt)).closest<HTMLElement>(byId(TestId.Common.ModalCard));
    if (!card) throw new Error('Missing draft prompt');
    return card;
};
const editor = () => get(byId(ProxyTestId.Editor));
const routes = () => get(byId(ProxyTestId.Routes));
function expectProgress(scope: HTMLElement) {
    expect(host.querySelectorAll(byId(TestId.Common.Loading))).toHaveLength(1);
    expect(scope.querySelector(byId(TestId.Common.Loading))).not.toBeNull();
}
const input = (selector = 'input') => get(selector, editor()) as HTMLInputElement;
const enter = async (field: HTMLElement, value: string) =>
    act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
async function toggle(label: string) {
    const caption = Array.from(host.querySelectorAll('label')).find(node => node.textContent?.trim() === label);
    const control = caption?.control;
    if (!caption || !(control instanceof HTMLButtonElement)) throw new Error(`Missing switch for ${label}`);
    expect(control.dataset.testid).toBe(TestId.Common.Switch);
    const checked = control.dataset.checked;
    await act(() => caption.click());
    expect(control.dataset.checked).toBe(checked === 'true' ? 'false' : 'true');
}
const page = <ProxySettingsPage view="page" t={t} active="en" files={files} />;
const models = (
    <>
        <ModelsFooterProxyEntry active="en" t={t} files={files} />
        <ProviderCardProxyEntry provider={{ provider: 'deepseek-account' }} configured keyConfigured t={t} />
    </>
);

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
    vi.spyOn(notifications, 'notifyProxy');
    sample.mockClear();
    download.mockClear();
});
afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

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

it('waits for save and offers an explicit picker when browser activation expired', async () => {
    const activation = { isActive: true };
    vi.stubGlobal('navigator', { userActivation: activation });
    await act(() => root.render(<ProxySettingsPage view="page" t={t} active="en" />));
    const open = vi.spyOn(get('input[type=file]'), 'click').mockImplementation(() => {});
    await click('Edit');
    await enter(input(), 'Changed');
    await click('Import');
    const save = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(save.promise);
    await click('Save', prompt());
    expect(button('Discard', prompt()).disabled).toBe(true);
    expect(open).not.toHaveBeenCalled();
    activation.isActive = false;
    await act(async () => save.resolve(Response.json({ ok: true, ...demoState() })));
    expect(open).not.toHaveBeenCalled();
    activation.isActive = true;
    await click('Choose JSON file');
    expect(open).toHaveBeenCalledOnce();
});

const updatedUrl = 'https://updated.example/check';
const updatedState = () => Response.json({ ok: true, ...demoState({ ...initialConfig, defaultTestUrl: updatedUrl }) });

async function startOverlappingSave(destination: 'switch' | 'import', revealPassword = false) {
    const readsBeforeSave = calls('state').length;
    await click('Edit', get('[data-profile=studio]'));
    await enter(input('input[type=url]'), updatedUrl);
    if (revealPassword) {
        await toggle('Authentication');
        await enter(input('input[type=password]'), 'fixture-password');
        await click('Show');
        const password = input('input[autocomplete=new-password]');
        expect(password.type).toBe('text');
        expect(password.value).toBe('fixture-password');
    }
    if (destination === 'switch') await click('Edit', get('[data-profile=build]'));
    else await click('Import');
    const save = Promise.withResolvers<Response>();
    const read = Promise.withResolvers<Response>();
    request
        .mockReturnValueOnce(save.promise)
        .mockResolvedValueOnce(Response.json({ ok: true, ...demoState() }))
        .mockReturnValueOnce(read.promise);
    await click('Save', prompt());
    await act(() => proxyStore.refresh());
    await act(async () => save.resolve(updatedState()));
    expect(calls('state')).toHaveLength(readsBeforeSave + 2);
    expect(proxyStore.snapshot.writing).toMatchObject({ phase: 'refreshing' });
    return read;
}

it.each(['switch', 'import'] as const)(
    'clears a confirmed draft and resumes %s on the newest read before the original returns',
    async destination => {
        await act(() => root.render(page));
        const slow = await startOverlappingSave(destination, true);
        expect(profileSession.current.draft).toBeNull();
        expect(profileSession.current.saving).toBe(false);
        expect(host.innerHTML).not.toContain('fixture-password');
        expect(host.querySelector(byId(ProxyTestId.Editor))).toBeNull();
        expect(host.querySelector(byId(ProxyTestId.DraftPrompt))).toBeNull();
        expect(sample).not.toHaveBeenCalled();
        await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
        await expect(proxyStore.bindProvider('openai-hub', null)).rejects.toThrow();
        await expect(proxyStore.importConfig(initialConfig)).rejects.toThrow();
        request.mockResolvedValueOnce(updatedState());
        await act(() => proxyStore.refresh());
        expect(proxyStore.snapshot.writing).toBe(false);
        if (destination === 'switch') {
            expect(input().value).toBe('Build network');
            expect(input('input[type=url]').value).toBe(updatedUrl);
            await enter(input(), 'Second draft');
        } else {
            expect(sample).toHaveBeenCalledOnce();
            await click('Cancel');
        }
        await act(async () => slow.resolve(Response.json({ ok: true, ...demoState() })));
        expect(proxyStore.snapshot.config.defaultTestUrl).toBe(updatedUrl);
        if (destination === 'switch') expect(input().value).toBe('Second draft');
        else expect(host.querySelector(byId(TestId.Common.ModalCard))).toBeNull();
        expect(sample).toHaveBeenCalledTimes(destination === 'import' ? 1 : 0);
        expect(calls('config')).toHaveLength(1);
        expect(calls('bind')).toHaveLength(0);
        expect(calls('import')).toHaveLength(0);
    }
);

it.each(['network', 'incomplete'])(
    'keeps an unconfirmed draft pending through reconciliation and never resumes its intended import (%s)',
    async reason => {
        const report = vi.spyOn(console, 'error').mockImplementation(() => {});
        await act(() => root.render(page));
        await click('Edit');
        await enter(input(), 'Unconfirmed');
        await click('Import');
        const read = Promise.withResolvers<Response>();
        if (reason === 'network') request.mockRejectedValueOnce(new Error('private transport detail'));
        else request.mockResolvedValueOnce(Response.json({ ok: true, error: 'private response detail' }));
        request.mockReturnValueOnce(read.promise);
        await click('Save', prompt());
        expect(proxyStore.snapshot.writing).toMatchObject({ phase: 'refreshing' });
        expect(profileSession.current.saving).toBe('profile');
        expect(input().value).toBe('Unconfirmed');
        await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
        await act(async () => read.resolve(updatedState()));
        expect(profileSession.current.saving).toBe(false);
        expect(input().value).toBe('Unconfirmed');
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('Failed to save proxy configuration', 'error');
        expect(report).toHaveBeenCalledExactlyOnceWith('Proxy Provider: request failed', {
            event: 'proxy_request_failed',
            operation: 'config',
            errorCode: 'write_unconfirmed'
        });
        expect(sample).not.toHaveBeenCalled();
        expect(calls('config')).toHaveLength(1);
    }
);

it.each(['failed', 'superseded'])('opens the next profile with the saved shared URL only after a current read (%s)', async reason => {
    await act(() => root.render(page));
    const read = await startOverlappingSave('switch');
    if (reason === 'failed') {
        await act(async () => read.reject(new Error('offline')));
        expect(host.textContent).toContain('Profile saved. Retry loading settings');
        expect(profileSession.current.draft).toBeNull();
        request.mockRejectedValueOnce(new Error('still offline'));
        await click('Retry');
        expect(profileSession.current.draft).toBeNull();
        request.mockResolvedValueOnce(updatedState());
        await click('Retry');
    } else {
        const newest = Promise.withResolvers<Response>();
        request.mockReturnValueOnce(newest.promise);
        await act(() => {
            void proxyStore.refresh();
        });
        await act(async () => read.resolve(Response.json({ ok: true, ...demoState() })));
        expect(profileSession.current.draft).toBeNull();
        expect(proxyStore.snapshot.writing).toMatchObject({ phase: 'refreshing' });
        await act(async () => newest.resolve(updatedState()));
    }
    expect(calls('config')).toHaveLength(1);
    expect(input().value).toBe('Build network');
    expect(input('input[type=url]').value).toBe(updatedUrl);
    await enter(input(), 'Renamed');
    await click('Save');
    expect(calls('config')).toHaveLength(2);
    expect(JSON.parse(String(calls('config')[1]?.[1].body)).defaultTestUrl).toBe(updatedUrl);
});

it.each([true, false, undefined])('waits for the replacement file input after Retry (activation: %s)', async active => {
    vi.stubGlobal('navigator', active === undefined ? {} : { userActivation: { isActive: active } });
    await act(() => root.render(<ProxySettingsPage view="page" t={t} active="en" />));
    const opened: HTMLInputElement[] = [];
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
        opened.push(this);
    });
    const read = await startOverlappingSave('import');
    await act(async () => read.reject(new Error('offline')));
    expect(opened).toHaveLength(0);
    request.mockResolvedValueOnce(updatedState());
    await click('Retry');
    expect(calls('config')).toHaveLength(1);
    if (!active) {
        expect(opened).toHaveLength(0);
        vi.stubGlobal('navigator', { userActivation: { isActive: true } });
        await click('Choose JSON file');
    }
    expect(opened).toHaveLength(1);
    expect(opened[0]).toBe(get('input[type=file]'));
    expect(calls('import')).toHaveLength(0);
});

it.each(['continue', 'cancel'])('resolves a deferred import once if the recovery read was superseded (%s)', async choice => {
    await act(() => root.render(models));
    await click('Proxy settings');
    const read = await startOverlappingSave('import');
    const newest = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(newest.promise);
    await act(() => {
        void proxyStore.refresh();
    });
    await act(async () => read.reject(new Error('offline')));
    expect(sample).not.toHaveBeenCalled();
    if (choice === 'cancel') await click('Cancel');
    await act(async () => newest.resolve(updatedState()));
    await act(() => proxyStore.refresh());
    expect(sample).toHaveBeenCalledTimes(choice === 'cancel' ? 0 : 1);
    expect(calls('config')).toHaveLength(1);
});

it.each(['cancel', 'unmount', 'unmount before reply', 'revoke'])('drops a deferred import on %s', async reason => {
    await act(() => root.render(page));
    const read = await startOverlappingSave('import');
    if (reason === 'unmount before reply') await act(() => root.render(null));
    await act(async () => read.reject(new Error('offline')));
    if (reason === 'cancel') await click('Cancel');
    if (reason === 'unmount') await act(() => root.render(null));
    if (reason === 'revoke') await act(() => proxyStore.publish({ error: 'proxyOwnerRequired' }));
    request.mockResolvedValueOnce(updatedState());
    await act(() => proxyStore.refresh());
    await act(() => root.render(page));
    expect(sample).not.toHaveBeenCalled();
    expect(calls('config')).toHaveLength(1);
    expect(host.querySelector(byId(TestId.Common.ModalCard))).toBeNull();
});

it('does not offer or allow a write before a valid initial state and recovers on explicit retry', async () => {
    proxyStore.cancelRefresh();
    await act(() =>
        root.render(
            <>
                {page}
                {models}
            </>
        )
    );
    await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    request.mockRejectedValueOnce(new Error('offline'));
    await act(() => proxyStore.refresh());
    expect(host.textContent).toContain('Failed to load proxy settings');
    expect(host.querySelector(byId(ProxyTestId.Form))).toBeNull();
    expect(host.querySelector(byId(TestId.Common.SelectTrigger))).toBeNull();
    await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
    await expect(proxyStore.importConfig(initialConfig)).rejects.toThrow();
    await expect(proxyStore.bindProvider('openai-hub', null)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    const retry = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(retry.promise);
    await click('Retry');
    expect(button('Retry').disabled).toBe(true);
    expect(button('Retry').querySelector(byId(TestId.Common.Loading))).not.toBeNull();
    await click('Retry');
    expect(calls('state')).toHaveLength(2);
    await act(async () => retry.resolve(Response.json({ ok: true, ...demoState() })));
    expect(host.textContent).toContain('Studio EU');
    expect(button('Add profile').disabled).toBe(false);
});

it.each(['form', 'card'])('guards all writes while a slow %s binding is in flight and saves current bindings only', async entry => {
    await act(() =>
        root.render(
            <>
                {page}
                {models}
            </>
        )
    );
    await click('Edit');
    await enter(input(), 'Changed');
    await toggle('In use only');
    expect(routes().querySelectorAll(byId(TestId.Common.SelectTrigger))).toHaveLength(45);
    const wait = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(wait.promise);
    const card = get(byId(ProxyTestId.providerCard('deepseek-account')));
    const select = (scope: HTMLElement) => get(byId(TestId.Common.SelectTrigger), scope) as HTMLButtonElement;
    await act(() => select(entry === 'form' ? routes() : card).click());
    await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
    expect(calls('bind')).toHaveLength(1);
    expect(button('Save').disabled).toBe(true);
    expect(button('Import').disabled).toBe(true);
    expect(select(routes()).disabled).toBe(true);
    expect(select(card).disabled).toBe(true);
    expectProgress(entry === 'form' ? routes() : card);
    await click('Save');
    await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
    await expect(proxyStore.importConfig(initialConfig)).rejects.toThrow();
    await expect(proxyStore.bindProvider('openai-hub', null)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    const bindings = { ...initialConfig.providerBindings, [entry === 'form' ? 'openai-hub' : 'deepseek-account']: 'build' };
    await act(async () => wait.resolve(Response.json({ ok: true, ...demoState({ ...initialConfig, providerBindings: bindings }) })));
    expect(host.querySelector(byId(TestId.Common.Loading))).toBeNull();
    expect(select(card).disabled).toBe(false);
    await click('Save');
    expect(JSON.parse(String(calls('config')[0]?.[1].body)).providerBindings).toEqual(bindings);
});

it.each(['network', 'JSON', 'incomplete', '500', '502'])(
    'reconciles an uncertain bind (%s) and guards the draft across failed reads',
    async reason => {
        const report = vi.spyOn(console, 'error').mockImplementation(() => {});
        await act(() => root.render(page));
        await click('Edit');
        await enter(input(), 'Still editing');
        if (reason === 'network') request.mockRejectedValueOnce(new Error('offline'));
        else if (reason === '500') request.mockResolvedValueOnce(Response.json({ ok: false }, { status: 500 }));
        else if (reason === '502') request.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));
        else request.mockResolvedValueOnce(reason === 'JSON' ? new Response('{') : Response.json({ ok: true }));
        const reload = Promise.withResolvers<Response>();
        request.mockReturnValueOnce(reload.promise);
        await act(() => get(byId(TestId.Common.SelectTrigger), routes()).click());
        await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
        expect(calls('state')).toHaveLength(1);
        expect(button('Save').disabled).toBe(true);
        expectProgress(routes());
        await enter(get('input[type=search]'), 'qwen');
        expectProgress(get('h3', get('input[type=search]').closest('section') ?? host));
        await enter(get('input[type=search]'), '');
        expectProgress(routes());
        await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
        await act(async () => reload.reject(new Error('offline')));
        request.mockResolvedValueOnce(Response.json({ ok: true }));
        await click('Retry');
        expect(host.textContent).toContain('Failed to load proxy settings');
        await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
        expect(calls('config')).toHaveLength(0);
        const changed = { ...initialConfig, providerBindings: { 'openai-hub': 'build' } };
        request.mockResolvedValueOnce(Response.json({ ok: true, ...demoState(changed) }));
        await click('Retry');
        expect(input().value).toBe('Still editing');
        await click('Save');
        expect(calls('bind')).toHaveLength(1);
        expect(report.mock.calls.map(([, context]) => context)).toEqual([
            { event: 'proxy_request_failed', operation: 'bind', errorCode: 'write_unconfirmed' },
            { event: 'proxy_request_failed', operation: 'state', errorCode: 'request_failed' },
            { event: 'proxy_request_failed', operation: 'state', errorCode: 'invalid_response' }
        ]);
        expect(JSON.parse(String(calls('config')[0]?.[1].body)).providerBindings).toEqual(changed.providerBindings);
    }
);

it('keeps progress on the initiating card through recovery until the newest read wins', async () => {
    await act(() =>
        root.render(
            <>
                {page}
                {models}
            </>
        )
    );
    const card = get(byId(ProxyTestId.providerCard('deepseek-account')));
    const recovery = Promise.withResolvers<Response>();
    const current = Promise.withResolvers<Response>();
    request.mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(recovery.promise).mockReturnValueOnce(current.promise);
    await act(() => get(byId(TestId.Common.SelectTrigger), card).click());
    await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
    expectProgress(card);
    await act(() => {
        void proxyStore.refresh();
    });
    await act(async () => recovery.resolve(Response.json({ ok: true, ...demoState() })));
    expectProgress(card);
    expect(button('Add profile').disabled).toBe(true);
    await act(async () => current.resolve(Response.json({ ok: true, ...demoState() })));
    expect(host.querySelector(byId(TestId.Common.Loading))).toBeNull();
    expect(button('Add profile').disabled).toBe(false);
    expect(calls('bind')).toHaveLength(1);
    expect(calls('state')).toHaveLength(2);
});

it('indicates reconciliation after a confirmed save closes the editor', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), 'Updated');
    const write = Promise.withResolvers<Response>();
    const reload = Promise.withResolvers<Response>();
    request
        .mockReturnValueOnce(write.promise)
        .mockResolvedValueOnce(Response.json({ ok: true, ...demoState() }))
        .mockReturnValueOnce(reload.promise);
    await click('Save');
    await act(() => proxyStore.refresh());
    await act(async () => write.resolve(updatedState()));
    expect(host.querySelector(byId(ProxyTestId.Editor))).toBeNull();
    expectProgress(get(byId(ProxyTestId.Form)));
    expect(button('Add profile').disabled).toBe(true);
    await act(async () => reload.resolve(updatedState()));
    expect(button('Add profile').disabled).toBe(false);
    expect(host.querySelector(byId(TestId.Common.Loading))).toBeNull();
    expect(calls('config')).toHaveLength(1);
});

it.each(['json', 'empty'])('does not repeat an acknowledged HTTP 400 or trigger a recovery read (%s)', async body => {
    await act(() => root.render(page));
    request.mockResolvedValueOnce(body === 'empty' ? new Response(null, { status: 400 }) : Response.json({ ok: false }, { status: 400 }));
    await act(() => get(byId(TestId.Common.SelectTrigger), routes()).click());
    await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
    expect(calls('bind')).toHaveLength(1);
    expect(calls('state')).toHaveLength(0);
    expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('Failed to bind provider proxy', 'error');
    expect(host.textContent).not.toContain('Failed to bind provider proxy');
    expect(button('Add profile').disabled).toBe(false);
});

it('does not duplicate a new profile on retry if the first POST succeeded but the response was lost', async () => {
    await act(() => root.render(page));
    await click('Add profile');
    await enter(input(), 'New');
    await enter(get('input[placeholder="proxy.corp.local or 127.0.0.1"]'), 'proxy.example');
    request.mockImplementationOnce(async (url, init) => {
        await backend.request(url, init);
        throw new Error('offline');
    });
    await click('Save');
    expect(input().value).toBe('New');
    expect(calls('state')).toHaveLength(1);
    expect(proxyStore.snapshot.config.profiles).toHaveLength(3);
    await click('Save');
    expect(proxyStore.snapshot.config.profiles).toHaveLength(3);
    expect(proxyStore.snapshot.config.profiles.filter(p => p.name === 'New')).toHaveLength(1);
});

it('blocks stale writes after a successful bind and overlapping failed reload until an authoritative retry', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), 'Changed');
    const write = Promise.withResolvers<Response>();
    const reload = Promise.withResolvers<Response>();
    const changed = { ...initialConfig, providerBindings: { 'openai-hub': 'build' } };
    request
        .mockReturnValueOnce(write.promise)
        .mockResolvedValueOnce(Response.json({ ok: true, ...demoState() }))
        .mockReturnValueOnce(reload.promise);
    await act(() => get(byId(TestId.Common.SelectTrigger), routes()).click());
    await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
    await act(() => proxyStore.refresh());
    expectProgress(routes());
    await act(async () => write.resolve(Response.json({ ok: true, ...demoState(changed) })));
    expect(calls('state')).toHaveLength(2);
    expectProgress(routes());
    expect(button('Save').disabled).toBe(true);
    await act(async () => reload.reject(new Error('offline')));
    expect(host.textContent).toContain('Failed to load proxy settings');
    await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
    expect(calls('config')).toHaveLength(0);
    request.mockResolvedValueOnce(Response.json({ ok: true, ...demoState(changed) }));
    await click('Retry');
    expect(input().value).toBe('Changed');
    await click('Save');
    expect(JSON.parse(String(calls('config')[0]?.[1].body)).providerBindings).toEqual(changed.providerBindings);
});

it.each([true, false])(
    'resolves an in-flight save across page unmount and gear opening without a stale draft prompt (success: %s)',
    async success => {
        await act(() => root.render(page));
        await click('Edit');
        await enter(input(), 'Saving draft');
        const saving = Promise.withResolvers<Response>();
        request.mockReturnValueOnce(saving.promise);
        await click('Save');
        await act(() => root.render(models));
        const subscribers = proxyStore.listeners.size;
        await click('Proxy settings', get(byId(ProxyTestId.providerCard('deepseek-account'))));
        expect(proxyStore.listeners.size).toBe(subscribers);
        expect(host.querySelector(byId(ProxyTestId.DraftPrompt))).toBeNull();
        const saved = {
            ...initialConfig,
            profiles: initialConfig.profiles.map(p => (p.id === 'studio' ? { ...p, name: 'Saving draft' } : p))
        };
        const response = () => Response.json({ ok: true, ...demoState(saved) });
        if (success) request.mockResolvedValueOnce(response());
        await act(async () => saving.resolve(success ? response() : new Response(null, { status: 503 })));
        expect(host.querySelector(byId(ProxyTestId.DraftPrompt))).toBeNull();
        expect(calls('config')).toHaveLength(1);
        if (success) {
            expect(host.querySelector(byId(ProxyTestId.Editor))).toBeNull();
            expect(host.textContent).toContain('Saving draft');
        } else {
            expect(input().value).toBe('Saving draft');
            expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('Failed to save proxy configuration', 'error');
            expect(button('Save').disabled).toBe(false);
        }
    }
);

it('checks the name before testing a valid address and never flags the host for a blank name', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), '   ');
    await click('Test connection');
    expect(input().closest('label')?.textContent).toContain('Profile Name is required.');
    expect(document.activeElement === input()).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(notifications.notifyProxy).not.toHaveBeenCalled();
});

it('focuses the invalid profile field without sending a global notification', async () => {
    await act(() => root.render(page));
    await click('Edit');
    for (const [selector, valid, message] of [
        ['input', 'Example', 'Profile Name is required.'],
        ['input[placeholder="proxy.corp.local or 127.0.0.1"]', 'proxy.example', 'Valid proxy Host'],
        ['input[type=number]', '8443', 'Port must be an integer']
    ] as const) {
        const field = input(selector);
        await enter(field, '');
        await click('Save');
        expect(document.activeElement === field).toBe(true);
        expect(field.closest('label')?.textContent).toContain(message);
        await enter(field, valid);
        expect(editor().textContent).not.toContain(message);
    }
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(
        Response.json({ ok: false, tcpOk: true, httpOk: false, tcpLatencyMs: 18, failureReason: 'testInvalidUrl' })
    );
    await click('Test connection');
    const url = input('input[type=url]');
    expect(document.activeElement === url).toBe(true);
    expect(url.closest('label')?.textContent).toContain('Enter a valid HTTP or HTTPS test URL.');
    expect(url.closest('label')?.textContent).toContain('TCP connected in 18 ms');
    expect(notifications.notifyProxy).not.toHaveBeenCalled();
});

it('retains the draft on server errors but never renders a raw response or diagnostic fragment', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), 'Changed');
    request.mockResolvedValueOnce(Response.json({ ok: false, error: 'private-fragment' }, { status: 400 }));
    await click('Save');
    expect(input().value).toBe('Changed');
    expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('Failed to save proxy configuration', 'error');
    request.mockResolvedValueOnce(Response.json({ ok: false, tcpOk: false, httpOk: false, failureReason: 'private-fragment' }));
    await click('Test connection');
    expect(editor().textContent).toContain('Could not run the connection test.');
    expect(host.innerHTML).not.toContain('private-fragment');
});

describe('Proxy settings (operations shared with the window)', () => {
    it('shows a single pending import from reading the plain example through writing it', async () => {
        await act(() => root.render(page));
        const read = Promise.withResolvers<string>();
        const write = Promise.withResolvers<Response>();
        sample.mockReturnValueOnce(read.promise);
        request.mockReturnValueOnce(write.promise);
        await click('Import');
        expectProgress(button('Import'));
        expect(button('Import').disabled).toBe(true);
        await click('Import');
        expect(sample).toHaveBeenCalledOnce();
        expect(request).not.toHaveBeenCalled();
        await act(async () => read.resolve(JSON.stringify(initialConfig)));
        expectProgress(button('Import'));
        await click('Import');
        expect(calls('import')).toHaveLength(1);
        await act(async () => write.resolve(Response.json({ ok: true, ...demoState() })));
        expect(host.querySelector(byId(TestId.Common.Loading))).toBeNull();
        expect(button('Import').disabled).toBe(false);
    });

    it.each(['build', 'studio'])('shows progress only at the active delete button for %s', async id => {
        await act(() => root.render(page));
        const write = Promise.withResolvers<Response>();
        request.mockReturnValueOnce(write.promise);
        const row = get(`[data-profile=${id}]`);
        await click('Delete', row);
        const target = id === 'studio' ? get(byId(TestId.Common.ModalCard)) : row;
        if (target !== row) {
            expect(get('h2', target).textContent).toBe('Delete profile');
            expect(document.activeElement === button('Cancel', target)).toBe(true);
            await click('Delete', target);
        }
        expectProgress(button('Delete', target));
        expect(button('Delete', target).disabled).toBe(true);
        await click('Delete', target);
        expect(calls('config')).toHaveLength(1);
        const config = JSON.parse(String(calls('config')[0]?.[1].body));
        await act(async () => write.resolve(Response.json({ ok: true, ...demoState(config) })));
        expect(host.querySelector(byId(TestId.Common.Loading))).toBeNull();
        expect(host.contains(row)).toBe(false);
        expect(button('Add profile').disabled).toBe(false);
    });

    it.each(['page', 'models'])('edits masked credentials, tests, saves the global URL and cancels on %s', async entry => {
        await act(() => root.render(entry === 'page' ? page : models));
        if (entry !== 'page') await click('Proxy settings');
        expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
        expect(Boolean(host.querySelector(byId(TestId.Common.ModalBackdrop)))).toBe(entry !== 'page');
        await click('Edit', get('[data-profile=build]'));
        expect(editor().textContent).toContain('d***o');
        expect(editor().textContent).toContain('Leave both fields blank to keep saved credentials.');
        expect(editor().textContent).toContain('Port (1–65535)');
        expect(input('input[type=number]').min).toBe('1');
        expect(input('input[type=number]').max).toBe('65535');
        expect(input('input[type=password]').value).toBe('');
        await click('Show');
        expect(editor().querySelector('input[type=password]')).toBeNull();
        await click('Hide');
        await toggle('Authentication');
        expect(editor().querySelector('input[type=password]')).toBeNull();
        await toggle('Authentication');
        await toggle('Verify TLS certificates');
        expect(get('[data-profile=build]').textContent).not.toContain('TLS verification disabled');
        await enter(input('input[type=url]'), 'https://target.example/test');
        await click('Test connection');
        expect(editor().textContent).toContain('TCP: 18 ms. HTTP response: 200 (86 ms)');
        expect(calls('config')).toHaveLength(0);
        await click('Save');
        expect(calls('config')).toHaveLength(1);
        expect(JSON.parse(String(calls('config')[0]?.[1].body))).toMatchObject({
            profiles: [{ id: 'studio' }, { id: 'build', ignoreSslErrors: true, auth: { enabled: true, username: '', password: '' } }]
        });
        expect(get('[data-profile=build]').textContent).toContain('TLS verification disabled');
        await click('Edit');
        expect(input('input[type=url]').value).toBe('https://target.example/test');
        await enter(input(), 'Draft only');
        await click('Cancel');
        expect(proxyStore.snapshot.config.profiles[0]?.name).toBe('Studio EU');
        expect(profileSession.current.draft).toBeNull();
        await click('Add profile');
        await enter(input(), 'New');
        await enter(get('input[placeholder="proxy.corp.local or 127.0.0.1"]'), 'proxy.example');
        await click('Save');
        expect(proxyStore.snapshot.config.profiles).toHaveLength(3);
        await act(() => button('Delete', get('[data-profile=studio]')).focus());
        await click('Delete', get('[data-profile=studio]'));
        expect(host.textContent).toContain('OpenAI Hub');
        await click('Delete', Array.from(host.querySelectorAll(byId(TestId.Common.ModalCard))).at(-1));
        expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBeNull();
        expect(proxyStore.snapshot.config.profiles).toHaveLength(2);
        expect(document.activeElement === button('Add profile')).toBe(true);
        await act(async () => get(byId(TestId.Common.SelectTrigger), routes()).click());
        await act(async () => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(1).click());
        expect(calls('bind')).toHaveLength(1);
        expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBe('build');
        await act(() => button('Export').focus());
        await click('Export');
        await click('Download Export');
        expect(document.activeElement === button('Export')).toBe(true);
        expect(calls('export')[0]?.[1].body).toBe(JSON.stringify({ includeCredentials: false }));
        sample.mockResolvedValueOnce(JSON.stringify(initialConfig));
        await click('Import');
        expect(calls('import')).toHaveLength(1);
        expect(proxyStore.snapshot.config).toEqual(initialConfig);
    });
    it.each([
        ['Export', 'Download Export'],
        ['Import', 'Import Without Credentials']
    ] as const)('shows progress and blocks a second %s while waiting', async (entry, action) => {
        await act(() => root.render(page));
        await click(entry);
        const pending = Promise.withResolvers<Response>();
        request.mockReturnValueOnce(pending.promise);
        await click(action);
        expect(button(action).disabled).toBe(true);
        expect(get(byId(TestId.Common.ModalCard)).querySelector(byId(TestId.Common.Loading))).not.toBeNull();
        await click(action);
        expect(request).toHaveBeenCalledOnce();
        await act(async () => pending.resolve(new Response(null, { status: 400 })));
        expect(button(action).disabled).toBe(false);
        expect(host.querySelector(byId(TestId.Common.Loading))).toBeNull();
    });
    it('separates password validation from general transfer failures and keeps the dialog open', async () => {
        await act(() => root.render(page));
        await click('Import');
        const password = get('input[type=password]');
        await enter(password, 'synthetic');
        const error = 'Invalid password for encrypted credentials';
        request.mockResolvedValueOnce(Response.json({ ok: false, error }, { status: 400 }));
        await click('Decrypt & Import');
        expect(password.closest('label')?.textContent).toContain(error);
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await enter(password, 'corrected');
        request.mockResolvedValueOnce(Response.json({ ok: false, error: 'private-fragment' }, { status: 400 }));
        await click('Decrypt & Import');
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('Failed to import proxy configuration', 'error');
        expect(host.textContent).not.toContain('private-fragment');
        expect(get('input[type=password]') === password).toBe(true);
        expect(password.closest('label')?.textContent).not.toContain(error);
    });
    it('exports with a password, asks before encrypted import and omits the password when skipping credentials', async () => {
        await act(() => root.render(page));
        await click('Export');
        expect(get('[role="dialog"] h2').textContent).toBe('Export settings');
        await act(() => get('input[type=checkbox]').click());
        await click('Download Export');
        expect(calls('export')).toHaveLength(0);
        expect(get('input[type=password]').closest('label')?.textContent).toContain('Please enter a password');
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await enter(get('input[type=password]'), 'synthetic');
        await click('Download Export');
        expect(JSON.parse(String(calls('export')[0]?.[1].body))).toEqual({ includeCredentials: true, password: 'synthetic' });
        expect(download).toHaveBeenCalledOnce();
        for (const skipCredentials of [true, false]) {
            await click('Import');
            expect(get('[role="dialog"] h2').textContent).toBe('Import settings');
            await enter(get('input[type=password]'), 'synthetic');
            await click(skipCredentials ? 'Import Without Credentials' : 'Decrypt & Import');
            expect(JSON.parse(String(calls('import').at(-1)?.[1].body))).toMatchObject({
                skipCredentials,
                password: skipCredentials ? '' : 'synthetic'
            });
            expect(host.querySelector('input[type=password]')).toBeNull();
        }
    });
});

describe.each(['switch', 'import'])('draft guard before %s', destination => {
    it.each(['Save', 'Discard', 'Stay', 'failed save'])('%s', async choice => {
        await act(() => root.render(page));
        await click('Edit');
        await enter(input(), 'Changed');
        if (destination === 'import') await act(() => button('Import').focus());
        await click(destination === 'switch' ? 'Edit' : 'Import');
        expect(sample).not.toHaveBeenCalled();
        expect(prompt().textContent).toContain('Changed');
        expect(document.activeElement === button('Stay', prompt())).toBe(true);
        if (choice === 'failed save') backend.failNext('failSave');
        await click(choice === 'failed save' ? 'Save' : choice, prompt());
        expect(calls('config')).toHaveLength(choice === 'Save' || choice === 'failed save' ? 1 : 0);
        expect(proxyStore.snapshot.config.profiles[0]?.name).toBe(choice === 'Save' ? 'Changed' : 'Studio EU');
        if (choice === 'Stay' || choice === 'failed save') {
            expect(input().value).toBe('Changed');
            expect(sample).not.toHaveBeenCalled();
            if (choice === 'failed save')
                expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('Failed to save proxy configuration', 'error');
        } else if (destination === 'switch') expect(input().value).toBe('Build network');
        else {
            expect(sample).toHaveBeenCalledOnce();
            expect(host.textContent).toContain('Import settings');
            await click('Cancel');
            expect(document.activeElement === button('Import')).toBe(true);
        }
    });
});

it('protects one draft across page unmount and entry through the models gear, including keyboard cancellation', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), 'Draft');
    await act(() => root.render(models));
    const gear = button('Proxy settings', get(byId(ProxyTestId.providerCard('deepseek-account'))));
    await act(() => gear.focus());
    await act(async () => gear.click());
    expect(prompt().textContent).toContain('Draft');
    expect(document.activeElement === button('Stay', prompt())).toBe(true);
    await click('Stay', prompt());
    expect(input().value).toBe('Draft');
    expect(document.activeElement).toBe(input());
    await act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(prompt().textContent).toContain('Before closing settings');
    expect(document.activeElement === button('Stay', prompt())).toBe(true);
    await click('Save', prompt());
    expect(proxyStore.snapshot.modalOpen).toBe(false);
    expect(document.activeElement).toBe(gear);
    await act(() => root.render(page));
    expect(host.textContent).toContain('Draft');
    expect(calls('config')).toHaveLength(1);
});

it.each(['Save', 'Discard'])('keeps one editor and restores the Models opener after %s', async choice => {
    await act(() =>
        root.render(
            <>
                {page}
                {models}
            </>
        )
    );
    await click('Edit');
    await enter(input(), 'Draft');
    await click('Proxy settings');
    await click('Stay', prompt());
    expect(proxyStore.snapshot.modalOpen).toBe(false);
    expect(input().value).toBe('Draft');
    const opener = button('Proxy settings', get(byId(ProxyTestId.FooterBar)));
    opener.focus();
    await click('Proxy settings');
    await click(choice, prompt());
    expect(proxyStore.snapshot.modalOpen).toBe('models');
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    await act(() => get(byId(TestId.Common.ModalClose)).click());
    expect(document.activeElement === opener).toBe(true);
});

it('clears credentials synchronously on revocation and ignores an old file read after restoration', async () => {
    await act(() => root.render(page));
    await click('Edit', get('[data-profile=build]'));
    await enter(input('input[type=password]'), 'synthetic');
    await click('Show');
    expect(JSON.stringify(proxyStore.snapshot)).not.toContain('synthetic');
    await act(() => proxyStore.publish({ error: 'proxyOwnerRequired' }));
    expect(profileSession.current.draft).toBeNull();
    expect(host.querySelector('input')).toBeNull();
    expect(host.innerHTML).not.toContain('synthetic');
    await act(() => backend.show());
    const file = Promise.withResolvers<string>();
    sample.mockReturnValueOnce(file.promise);
    await click('Import');
    await act(() => proxyStore.publish({ error: 'proxyOwnerRequired' }));
    await act(() => backend.show());
    await act(async () => file.resolve(JSON.stringify(initialConfig)));
    expect(calls('import')).toHaveLength(0);
});

it('keeps Account routing priority even though the demo lists the API first', async () => {
    backend.reset('conflict');
    await proxyStore.bindProvider('deepseek-official', 'studio');
    const { providers, routes: activeRoutes, conflicts } = proxyStore.snapshot;
    expect(providers.slice(1, 3).map(p => p.id)).toEqual(['deepseek-official', 'deepseek-account']);
    expect(activeRoutes['api.deepseek.com']).toBe('build');
    expect(conflicts).toMatchObject([
        {
            appliedProfileName: 'Build network',
            providers: [
                { providerId: 'deepseek-account', profileId: 'build' },
                { providerId: 'deepseek-official', profileId: 'studio' },
                { providerId: 'deepseek', profileId: null }
            ]
        }
    ]);
});

it('searches all 45 by id, host or display name, retaining the filter and all conflict participants independently of bindings', async () => {
    backend.reset('conflict');
    const observers = new Map<Element, () => void>();
    vi.stubGlobal(
        'ResizeObserver',
        class {
            readonly measure: () => void;
            constructor(measure: () => void) {
                this.measure = measure;
            }
            observe(node: Element) {
                observers.set(node, this.measure);
            }
            disconnect() {
                for (const [node, callback] of observers) if (callback === this.measure) observers.delete(node);
            }
        }
    );
    await act(() =>
        root.render(
            <>
                {page}
                {models}
            </>
        )
    );
    expect(host.textContent).toContain('3 of 45');
    const list = routes();
    const content = get('div', list);
    Object.defineProperties(list, { clientHeight: { value: 120 }, scrollHeight: { get: () => content.childElementCount * 60 } });
    await act(() => observers.get(list)?.());
    expect(routes().tabIndex).toBe(0);
    routes().focus();
    expect(document.activeElement).toBe(routes());
    const search = get('input[type=search]');
    await enter(search, '  individual-CN ');
    await act(() => observers.get(content)?.());
    expect(routes().hasAttribute('tabindex')).toBe(false);
    expect(host.textContent).toContain('1 of 45');
    expect(routes().textContent).toContain('qwen-token-plan-individual-cn');
    expect(host.textContent).toContain('DeepSeek Account: Build network, DeepSeek API: Direct, deepseek: Direct');
    expect(host.textContent).toContain('Active proxy "Build network"');
    expect(get(byId(ProxyTestId.FooterBar)).textContent).toContain('1 host conflict');
    expect(get(byId(ProxyTestId.providerCard('deepseek-account'))).textContent).toContain('active proxy: Build network');
    await enter(search, 'chatgpt.com');
    expect(routes().textContent).toContain('openai-codex');
    await enter(search, 'DeepSeek API');
    expect(host.textContent).toContain('1 of 45');
    await click('Clear search');
    expect(document.activeElement).toBe(search);
    expect(host.textContent).toContain('3 of 45');
    await toggle('In use only');
    await enter(search, 'missing');
    expect(observers.has(list)).toBe(false);
    expect(observers.has(content)).toBe(false);
    expect(host.textContent).toContain('0 of 45');
    await click('Clear search');
    expect(host.textContent).toContain('45 of 45');
    await toggle('In use only');
    await act(() => proxyStore.publish({ ...demoState(), routableProviders: new Set() }));
    expect(host.textContent).toContain('No selectable models');
    await act(() => proxyStore.publish({ routableProviders: null }));
    expect(host.textContent).toContain('Model catalog unavailable');
    expect(host.textContent).toContain('45 of 45');
    await act(() => proxyStore.publish({ routableProviders: available }));
    expect(host.textContent).toContain('3 of 45');
    expect(request).not.toHaveBeenCalled();
});
