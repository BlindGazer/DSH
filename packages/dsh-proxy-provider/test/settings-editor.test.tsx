// @vitest-environment jsdom
import { type DshTranslate, TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { createDemoBackend, demoFiles, demoState, initialConfig } from '../demo/src/demoBackend.ts';
import { ProxyDemo } from '../demo/src/ProxyDemo.tsx';
import { available } from '../demo/src/providers.ts';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { profileSession } from '../src/client/features/profiles/profileSession.ts';
import { ProviderCardProxyEntry } from '../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../src/client/features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsPage } from '../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { proxyDictionaries } from '../src/shared/constants/localizations/ProxyLocalization.ts';
import { ProxyTestId } from '../src/shared/constants/testId.ts';

const initial = proxyStore.snapshot;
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

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    backend = createDemoBackend();
    backend.show();
    request.mockReset().mockImplementation(backend.request);
    vi.spyOn(proxyStore, 'request').mockImplementation(request);
    sample.mockClear();
    download.mockClear();
});
afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    proxyStore.cancelRefresh();
    proxyStore.publish(initial);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('runs the real demo with synthetic state, one localized notification, width, theme, models and card navigation', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    await act(() =>
        root.render(
            <DemoShell title="Proxy Provider">
                {({ locale, theme }) => <ProxyDemo locale={locale} theme={theme} backend={backend} />}
            </DemoShell>
        )
    );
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
    await click('Models');
    await click('Stay', prompt());
    expect(input().value).toBe('Example edit');
    await click('Save');
    expect(host.querySelectorAll('aside[data-queued]')).toHaveLength(1);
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
    expect(proxyStore.snapshot.writing).toBe('refreshing');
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

it('keeps an unconfirmed draft pending through reconciliation and never resumes its intended import', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), 'Unconfirmed');
    await click('Import');
    const read = Promise.withResolvers<Response>();
    request.mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(read.promise);
    await click('Save', prompt());
    expect(proxyStore.snapshot.writing).toBe('refreshing');
    expect(profileSession.current.saving).toBe(true);
    expect(input().value).toBe('Unconfirmed');
    await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
    await act(async () => read.resolve(updatedState()));
    expect(profileSession.current.saving).toBe(false);
    expect(input().value).toBe('Unconfirmed');
    expect(editor().textContent).toContain('Failed to save proxy configuration');
    expect(sample).not.toHaveBeenCalled();
    expect(calls('config')).toHaveLength(1);
});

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
        expect(proxyStore.snapshot.writing).toBe('refreshing');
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
    await click('Retry');
    expect(calls('state')).toHaveLength(2);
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
    await click('Save');
    await expect(proxyStore.saveConfig(initialConfig)).rejects.toThrow();
    await expect(proxyStore.importConfig(initialConfig)).rejects.toThrow();
    await expect(proxyStore.bindProvider('openai-hub', null)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    const bindings = { ...initialConfig.providerBindings, [entry === 'form' ? 'openai-hub' : 'deepseek-account']: 'build' };
    await act(async () => wait.resolve(Response.json({ ok: true, ...demoState({ ...initialConfig, providerBindings: bindings }) })));
    expect(select(card).disabled).toBe(false);
    await click('Save');
    expect(JSON.parse(String(calls('config')[0]?.[1].body)).providerBindings).toEqual(bindings);
});

it.each(['network', 'JSON', 'incomplete', '500', '502'])(
    'reconciles an uncertain bind (%s) and guards the draft across failed reads',
    async reason => {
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
        expect(JSON.parse(String(calls('config')[0]?.[1].body)).providerBindings).toEqual(changed.providerBindings);
    }
);

it.each(['json', 'empty'])('does not repeat an acknowledged HTTP 400 or trigger a recovery read (%s)', async body => {
    await act(() => root.render(page));
    request.mockResolvedValueOnce(body === 'empty' ? new Response(null, { status: 400 }) : Response.json({ ok: false }, { status: 400 }));
    await act(() => get(byId(TestId.Common.SelectTrigger), routes()).click());
    await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
    expect(calls('bind')).toHaveLength(1);
    expect(calls('state')).toHaveLength(0);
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
    await act(async () => write.resolve(Response.json({ ok: true, ...demoState(changed) })));
    expect(calls('state')).toHaveLength(2);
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
            expect(editor().textContent).toContain('Failed to save proxy configuration');
            expect(button('Save').disabled).toBe(false);
        }
    }
);

it('retains the draft on server errors but never renders a raw response or diagnostic fragment', async () => {
    await act(() => root.render(page));
    await click('Edit');
    await enter(input(), 'Changed');
    request.mockResolvedValueOnce(Response.json({ ok: false, error: 'private-fragment' }, { status: 400 }));
    await click('Save');
    expect(input().value).toBe('Changed');
    expect(editor().textContent).toContain('Failed to save proxy configuration');
    request.mockResolvedValueOnce(Response.json({ ok: false, tcpOk: false, httpOk: false, failureReason: 'private-fragment' }));
    await click('Test connection');
    expect(editor().textContent).toContain('Could not run the connection test.');
    expect(host.innerHTML).not.toContain('private-fragment');
});

describe('Proxy settings (operations shared with the window)', () => {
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
        await enter(input('input[type=url]'), 'https://target.example/test');
        await click('Test connection');
        expect(editor().textContent).toContain('TCP: 18 ms. HTTP response: 200 (86 ms)');
        expect(calls('config')).toHaveLength(0);
        await click('Save');
        expect(calls('config')).toHaveLength(1);
        expect(JSON.parse(String(calls('config')[0]?.[1].body))).toMatchObject({
            profiles: [{ id: 'studio' }, { id: 'build', ignoreSslErrors: true, auth: { enabled: true, username: '', password: '' } }]
        });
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
        await click('Delete', get('[data-profile=studio]'));
        expect(host.textContent).toContain('OpenAI Hub');
        await click('Delete', Array.from(host.querySelectorAll(byId(TestId.Common.ModalCard))).at(-1));
        expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBeNull();
        expect(proxyStore.snapshot.config.profiles).toHaveLength(2);
        await act(async () => get(byId(TestId.Common.SelectTrigger), routes()).click());
        await act(async () => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(1).click());
        expect(calls('bind')).toHaveLength(1);
        expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBe('build');
        await click('Export');
        await click('Download Export');
        expect(calls('export')[0]?.[1].body).toBe(JSON.stringify({ includeCredentials: false }));
        sample.mockResolvedValueOnce(JSON.stringify(initialConfig));
        await click('Import');
        expect(calls('import')).toHaveLength(1);
        expect(proxyStore.snapshot.config).toEqual(initialConfig);
    });
    it('exports with a password, asks before encrypted import and omits the password when skipping credentials', async () => {
        await act(() => root.render(page));
        await click('Export');
        await act(() => get('input[type=checkbox]').click());
        await click('Download Export');
        expect(calls('export')).toHaveLength(0);
        await enter(get('input[type=password]'), 'synthetic');
        await click('Download Export');
        expect(JSON.parse(String(calls('export')[0]?.[1].body))).toEqual({ includeCredentials: true, password: 'synthetic' });
        expect(download).toHaveBeenCalledOnce();
        for (const skipCredentials of [true, false]) {
            await click('Import');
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
        await click(destination === 'switch' ? 'Edit' : 'Import');
        expect(sample).not.toHaveBeenCalled();
        expect(prompt().textContent).toContain('Changed');
        if (choice === 'failed save') backend.failNextSave();
        await click(choice === 'failed save' ? 'Save' : choice, prompt());
        expect(calls('config')).toHaveLength(choice === 'Save' || choice === 'failed save' ? 1 : 0);
        expect(proxyStore.snapshot.config.profiles[0]?.name).toBe(choice === 'Save' ? 'Changed' : 'Studio EU');
        if (choice === 'Stay' || choice === 'failed save') {
            expect(input().value).toBe('Changed');
            expect(sample).not.toHaveBeenCalled();
            if (choice === 'failed save') expect(editor().textContent).toContain('Failed to save proxy configuration');
        } else if (destination === 'switch') expect(input().value).toBe('Build network');
        else {
            expect(sample).toHaveBeenCalledOnce();
            expect(host.textContent).toContain('Import settings');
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
    expect(prompt().contains(document.activeElement)).toBe(true);
    await click('Stay', prompt());
    expect(input().value).toBe('Draft');
    expect(document.activeElement).toBe(input());
    await act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(prompt().textContent).toContain('Before closing settings');
    await click('Save', prompt());
    expect(proxyStore.snapshot.modalOpen).toBe(false);
    expect(document.activeElement).toBe(gear);
    await act(() => root.render(page));
    expect(host.textContent).toContain('Draft');
    expect(calls('config')).toHaveLength(1);
});

it('can stay on the original active page without opening a duplicate editor', async () => {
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
    await click('Proxy settings');
    await click('Discard', prompt());
    expect(proxyStore.snapshot.modalOpen).toBe('models');
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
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
    expect(host.textContent).toContain('DeepSeek API: Direct, DeepSeek Account: Build network, deepseek: Direct');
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
