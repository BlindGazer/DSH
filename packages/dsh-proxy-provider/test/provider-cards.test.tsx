// @vitest-environment jsdom
import { type DshSlotRegistrationOptions, type DshThemeProps, type DshTranslate, TestId } from '@kalex/dsh-core';
import { act, type FunctionComponent } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apply, ModelsFooterProxyEntry, ProviderCardProxyEntry } from '../src/client/app/index.tsx';
import type { ModelDirectories } from '../src/client/app/modelCatalog.ts';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { profileSession } from '../src/client/features/profiles/profileSession.ts';
import type { ProviderCardProxyEntryProps } from '../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { proxyDictionaries } from '../src/shared/constants/localizations/ProxyLocalization.ts';
import { ProxyTestId } from '../src/shared/constants/testId.ts';
import { isolateProxyEditor } from './isolateProxyEditor.ts';

const initial = proxyStore.snapshot;
const getSnapshot = () => ({ active: 'en', revision: 0 }) as const;
const t: DshTranslate = (key, params) => (key === 'hosts' ? String(params?.hosts) : key);
const profiles = ['First', 'Second'].map(name => ({
    id: name,
    name,
    protocol: 'http' as const,
    host: 'proxy.test',
    port: 8080,
    ignoreSslErrors: false,
    auth: { enabled: false, hasCredentials: false, usernameMask: '' }
}));
const official = { id: 'deepseek-official', name: 'DeepSeek', settingsNs: 'llm-deepseek', hosts: ['official.test'] };
const pi = { id: 'deepseek', name: 'DeepSeek', settingsNs: 'pi-profile', hosts: ['pi.test'] };
const added = { id: 'added', name: 'Added', settingsNs: 'llm-new', hosts: ['added.test'] };
const config = { ...initial.config, profiles, providerBindings: { deepseek: 'First', 'deepseek-official': 'Second' } };

const fullState = { ok: true, config, providers: [pi], routes: {}, conflicts: [] };

function startWithSettings() {
    proxyStore.publish({ config, providers: [pi], loading: false });
}

function mountPlugin(
    modelDirectories: ModelDirectories = {
        readCatalog: async () => ({ status: 'ready', value: { routableProviders: [official.id, pi.id, added.id] } })
    }
) {
    const effects: Array<() => void> = [];
    const slots = new Map<DshSlotRegistrationOptions, FunctionComponent<ProviderCardProxyEntryProps & DshThemeProps>>();
    const events = new Map<string, () => void>();
    const subscribe = (event: string, listener: () => void) => {
        if (events.has(event)) throw new Error(`Duplicate listener: ${event}`);
        events.set(event, listener);
        return () => events.delete(event);
    };
    apply({
        modelDirectories,
        effect: setup => effects.push(setup()),
        on: subscribe,
        remote: { $on: subscribe },
        locale: { register: () => () => {}, bind: () => t, getLocale: getSnapshot, getSnapshot, subscribe: () => () => {} },
        slots: {
            inject: (_slot, setup) => {
                const dispose = setup();
                effects.push(dispose);
                return dispose;
            },
            register: <Props,>(options: DshSlotRegistrationOptions, component: FunctionComponent<Props>) => {
                if (options.name === 'settings.models.provider-card') {
                    slots.set(options, component as FunctionComponent<ProviderCardProxyEntryProps & DshThemeProps>);
                }
                return () => slots.delete(options);
            }
        }
    });
    return {
        slots,
        events,
        cards: (key: string) => [...slots].flatMap(([entry, component]) => (entry.key === key ? [component] : [])),
        emit(event: string) {
            const listener = events.get(event);
            if (!listener) throw new Error(`Missing listener: ${event}`);
            listener();
        },
        dispose() {
            while (effects.length) effects.pop()?.();
        }
    };
}

beforeEach(isolateProxyEditor);
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('uses the shared model catalog once per update, rejects stale responses and cleans up the listener', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const delayed = Promise.withResolvers<Awaited<ReturnType<ModelDirectories['readCatalog']>>>();
    const readCatalog = vi
        .fn<ModelDirectories['readCatalog']>()
        .mockResolvedValueOnce({ status: 'ready', value: { routableProviders: [pi.id] } })
        .mockReturnValueOnce(delayed.promise)
        .mockResolvedValueOnce({ status: 'ready', value: { routableProviders: [] } })
        .mockResolvedValueOnce({ status: 'error', value: { routableProviders: [pi.id] } })
        .mockRejectedValueOnce(new Error('private catalog detail'));
    vi.stubGlobal('fetch', async () => Response.json(fullState));
    const plugin = mountPlugin({ readCatalog });
    try {
        await vi.waitFor(() => expect(proxyStore.snapshot.routableProviders).toEqual(new Set([pi.id])));
        plugin.emit('llm/models-updated');
        await Promise.resolve();
        plugin.emit('llm/models-updated');
        await vi.waitFor(() => expect(proxyStore.snapshot.routableProviders).toEqual(new Set()));
        delayed.resolve({ status: 'ready', value: { routableProviders: [official.id] } });
        await delayed.promise;
        expect(proxyStore.snapshot.routableProviders).toEqual(new Set());
        expect(report).not.toHaveBeenCalled();
        plugin.emit('llm/models-updated');
        await vi.waitFor(() => expect(proxyStore.snapshot.routableProviders).toBeNull());
        await act(async () => plugin.emit('llm/models-updated'));
        expect(readCatalog).toHaveBeenCalledTimes(5);
        expect(report.mock.calls).toEqual(
            ['catalog_error', 'request_failed'].map(errorCode => [
                'Proxy Provider: model catalog unavailable',
                { event: 'model_catalog', operation: 'readCatalog', errorCode }
            ])
        );
        expect(proxyStore.snapshot.error).toBeNull();
        expect(proxyStore.snapshot.config.providerBindings).toEqual(config.providerBindings);
        expect(JSON.stringify(proxyStore.snapshot)).not.toContain('private catalog detail');
    } finally {
        plugin.dispose();
    }
    expect(plugin.events.size).toBe(0);
});

it('skips catalog reads while denied and reads once when the state confirms access again', async () => {
    const readCatalog = vi
        .fn<ModelDirectories['readCatalog']>()
        .mockResolvedValue({ status: 'ready', value: { routableProviders: [pi.id] } });
    let status = 200;
    const request = vi.fn(async () => Response.json(fullState, { status }));
    vi.stubGlobal('fetch', request);
    const plugin = mountPlugin({ readCatalog });
    try {
        await vi.waitFor(() => expect(proxyStore.snapshot.loading).toBe(false));
        expect(readCatalog).toHaveBeenCalledOnce();
        // Здесь ответ 403 приходит до отложенного чтения каталога того же события.
        for (const [next, count] of [
            [403, 1],
            [403, 1],
            [200, 2],
            [200, 3]
        ] as const) {
            status = next;
            await act(async () => plugin.emit('llm/models-updated'));
            expect(proxyStore.snapshot.error).toBe(next === 403 ? 'proxyOwnerRequired' : null);
            expect(proxyStore.snapshot.routableProviders).toEqual(next === 403 ? undefined : new Set([pi.id]));
            expect(readCatalog).toHaveBeenCalledTimes(count);
        }
        expect(request).toHaveBeenCalledTimes(5);
    } finally {
        plugin.dispose();
    }
    expect(plugin.events.size).toBe(0);
});

it('only reports current catalog failures, not pending, stale or disposed reads', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stale = Promise.withResolvers<Awaited<ReturnType<ModelDirectories['readCatalog']>>>();
    const late = Promise.withResolvers<Awaited<ReturnType<ModelDirectories['readCatalog']>>>();
    const readCatalog = vi
        .fn<ModelDirectories['readCatalog']>()
        .mockReturnValueOnce(stale.promise)
        .mockResolvedValueOnce({ status: 'loading', value: null })
        .mockResolvedValueOnce({ status: 'idle', value: null })
        .mockResolvedValueOnce({ status: 'ready', value: { routableProviders: [' '] } })
        .mockReturnValueOnce(late.promise);
    vi.stubGlobal('fetch', async () => Response.json(fullState));
    const plugin = mountPlugin({ readCatalog });
    try {
        await vi.waitFor(() => expect(readCatalog).toHaveBeenCalledOnce());
        await act(async () => plugin.emit('llm/models-updated'));
        stale.reject(new Error('stale'));
        await act(async () => plugin.emit('llm/models-updated'));
        expect(report).not.toHaveBeenCalled();
        await act(async () => plugin.emit('llm/models-updated'));
        expect(report).toHaveBeenCalledExactlyOnceWith('Proxy Provider: model catalog unavailable', {
            event: 'model_catalog',
            operation: 'readCatalog',
            errorCode: 'invalid_catalog'
        });
        await act(async () => plugin.emit('llm/models-updated'));
    } finally {
        plugin.dispose();
    }
    await act(async () => late.reject(new Error('disposed')));
    expect(report).toHaveBeenCalledOnce();
    expect(proxyStore.snapshot.routableProviders).toBeUndefined();
});

it('updates the open provider list and keeps exact route bindings through RC1 card and credential changes', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    let providers = [official, pi];
    const stale = Promise.withResolvers<Response>();
    let delayRead = false;
    const request = vi.fn(async (url: string, _options: RequestInit) => {
        if (url.endsWith('/bind')) {
            return Response.json({
                ...fullState,
                config: { ...config, providerBindings: { ...config.providerBindings, deepseek: null } },
                providers
            });
        }
        return delayRead ? stale.promise : Response.json({ ...fullState, providers });
    });
    vi.stubGlobal('fetch', request);
    const plugin = mountPlugin();
    const card = (id: string) => {
        const elements = host.querySelectorAll(`[data-testid="${ProxyTestId.providerCard(id)}"]`);
        expect(elements).toHaveLength(1);
        return elements.item(0);
    };
    const render = (configured: boolean, keyConfigured: boolean) =>
        act(async () => {
            root.render(
                <>
                    {providers.map(({ id, settingsNs, name }) => {
                        const provider = { provider: id, displayName: name, settingsNs, settingsPath: [], active: configured };
                        const adapterNs = id === pi.id ? 'llm-pi-ai' : settingsNs;
                        const components = plugin.cards(adapterNs);
                        expect(components).toHaveLength(1);
                        return components.map(Card => (
                            <Card
                                key={id}
                                provider={provider}
                                configured={configured}
                                keyConfigured={keyConfigured}
                                t={t}
                                useTheme={select => select({ active: { colorScheme: 'light' } })}
                            />
                        ));
                    })}
                    <ModelsFooterProxyEntry active="en" t={t} />
                </>
            );
        });
    try {
        await vi.waitFor(() => expect(proxyStore.snapshot.providers).toEqual(providers));
        await render(true, true);
        expect(card(pi.id).textContent).toContain('First');
        expect(card(official.id).textContent).toContain('Second');
        expect(plugin.cards(pi.id)).toHaveLength(0);
        expect(plugin.cards(official.id)).toHaveLength(0);
        expect(request.mock.calls.filter(([url]) => url.endsWith('/state'))).toHaveLength(1);

        await act(async () => card(pi.id).querySelector<HTMLButtonElement>('[aria-label="Proxy settings"]')?.click());
        expect(host.querySelectorAll('h2')).toHaveLength(1);
        expect(host.textContent).toContain('pi.test');
        providers = [{ ...pi, hosts: ['changed.test'] }, official];
        await act(async () => plugin.emit('settings/document-updated'));
        expect(host.textContent).toContain('changed.test');
        expect(host.textContent).not.toContain('pi.test');
        await render(true, false);
        expect(card(pi.id).textContent).toContain('First');
        expect(card(official.id).textContent).toContain('Second');

        providers = [...providers, added, { ...added, id: 'other', name: 'Other' }];
        await act(async () => plugin.emit('llm/adapters-updated'));
        expect(host.textContent).toContain('Added');
        expect(plugin.cards(added.id)).toHaveLength(0);
        await render(false, false);
        expect(card(pi.id).textContent).toContain('First');
        expect(card(added.id).textContent).toContain('Direct (No proxy)');
        for (const event of ['credentials/record-updated', 'credentials/reference-updated', 'connection/reset']) {
            providers = [{ ...pi, name: event }, official];
            await act(async () => plugin.emit(event));
            expect(host.textContent).toContain(event);
            expect(plugin.cards(added.settingsNs)).toHaveLength(0);
        }
        await render(true, true);
        const close = host.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.ModalClose}"]`);
        await act(() => close?.click());
        expect(host.querySelector('h2')).toBeNull();
        delayRead = true;
        const previousRead = proxyStore.refresh();
        await act(async () => card(pi.id).querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectTrigger}"]`)?.click());
        await act(async () => document.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectOption}"]`)?.click());
        expect(request.mock.calls.filter(([url]) => url.endsWith('/bind')).map(([, options]) => options.body)).toEqual([
            JSON.stringify({ providerId: pi.id, profileId: null })
        ]);
        await act(async () => {
            stale.resolve(Response.json({ ...fullState, providers }));
            await previousRead;
        });
        expect(card(pi.id).textContent).toContain('Direct (No proxy)');
        expect(card(official.id).textContent).toContain('Second');
        await act(() =>
            proxyStore.publish({
                config: { ...config, providerBindings: { deepseek: 'First' } },
                providers: [{ ...official, bindingId: pi.id }]
            })
        );
        expect(card(official.id).textContent).toContain('First');
    } finally {
        await act(() => root.unmount());
        host.remove();
        plugin.dispose();
    }
    expect(plugin.events.size).toBe(0);
    expect(plugin.slots.size).toBe(0);
    expect(proxyStore.listeners.size).toBe(0);
});

it.each(['bind', 'config', 'import'])('keeps directory updates that overlap a delayed %s reply', async action => {
    startWithSettings();
    const started = Promise.withResolvers<void>();
    const delayed = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', (url: string) => {
        if (url.endsWith('/state')) return Response.json({ ...fullState, providers: [added], routes: { 'added.test': 'First' } });
        started.resolve();
        return delayed.promise;
    });
    const write =
        action === 'bind'
            ? proxyStore.bindProvider(pi.id, 'First')
            : action === 'config'
              ? proxyStore.saveConfig(config)
              : proxyStore.importConfig(config);
    await started.promise;
    await proxyStore.refresh();
    delayed.resolve(Response.json(fullState));
    await write;
    expect(proxyStore.snapshot.providers).toEqual([added]);
    expect(proxyStore.snapshot.routes).toEqual({ 'added.test': 'First' });
});

it('does not reload or publish a write response from a disposed plugin', async () => {
    startWithSettings();
    const delayed = Promise.withResolvers<Response>();
    const request = vi.fn((_url: string) => delayed.promise);
    vi.stubGlobal('fetch', request);
    const write = proxyStore.bindProvider(official.id, 'First');
    proxyStore.cancelRefresh();
    const before = proxyStore.snapshot;
    expect(before).toEqual(initial);
    delayed.resolve(Response.json({ ...fullState, providers: [official] }));
    await write;
    expect(proxyStore.snapshot).toBe(before);
    expect(request.mock.calls.some(([url]) => url.endsWith('/state'))).toBe(false);
});

it.each([
    { action: 'bind', status: 401, active: 'ru' },
    { action: 'bind', status: 403, active: 'en' },
    { action: 'config', status: 403, active: 'ru' },
    { action: 'import', status: 401, active: 'en' }
] as const)('locks card and settings after $action returns $status ($active)', async ({ action, status, active }) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const state = {
        ok: true,
        config,
        providers: [pi],
        routes: { 'pi.test': 'First' },
        conflicts: [{ host: 'pi.test', appliedProfileId: 'First', appliedProfileName: 'First', providers: [] }]
    };
    const dictionary: Readonly<Record<string, string>> = proxyDictionaries[active];
    const translate: DshTranslate = key => dictionary[key] ?? key;
    const request = vi.fn(async (url: string) => (url.endsWith('/state') ? Response.json(state) : new Response(null, { status })));
    vi.stubGlobal('fetch', request);
    const trigger = () =>
        host.querySelector<HTMLButtonElement>(
            `[data-testid="${ProxyTestId.providerCard(pi.id)}"] [data-testid="${TestId.Common.SelectTrigger}"]`
        );
    const click = async (label: string) => {
        const button = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === translate(label));
        if (!button) throw new Error(`Missing ${label}`);
        await act(async () => button.click());
    };
    try {
        proxyStore.publish({ modalOpen: 'models' });
        await act(async () =>
            root.render(
                <>
                    <ProviderCardProxyEntry provider={{ provider: pi.id }} configured keyConfigured t={translate} />
                    <ModelsFooterProxyEntry active={active} t={translate} />
                </>
            )
        );
        expect(trigger()).toBeTruthy();
        if (action === 'bind') {
            await act(async () => trigger()?.click());
            await act(async () => document.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectOption}"]`)?.click());
        } else if (action === 'config') {
            await click('Edit');
            await act(() => host.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.Switch}"]`)?.click());
            await click('Save');
        } else {
            const input = host.querySelector('input[type=file]');
            if (!input) throw new Error('Missing import control');
            Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify(config) }] });
            await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
        }
        expect(request.mock.calls.map(([url]) => url.split('/').at(-1))).toEqual(['state', action]);
        const denied = () => {
            expect(proxyStore.snapshot).toEqual({ ...initial, modalOpen: 'models', loading: false, error: 'proxyOwnerRequired' });
            expect(host.querySelector('[role=alert]')?.textContent).toBe(
                active === 'ru' ? 'Настройки прокси доступны только владельцу DSH.' : 'Only the DSH owner can access proxy settings.'
            );
            expect(host.querySelector(`[data-testid="${ProxyTestId.providerCard(pi.id)}"]`)?.textContent).toContain(
                translate('proxyOwnerRequired')
            );
            expect(trigger()).toBeNull();
            expect(host.querySelector('input[type=file]')).toBeNull();
            expect(host.textContent).not.toContain('proxy.test');
        };
        denied();
        request.mockRejectedValueOnce(new Error('offline'));
        await act(() => proxyStore.refresh());
        denied();
        await act(() => proxyStore.refresh());
        expect(proxyStore.snapshot.error).toBeNull();
        expect(trigger()?.textContent).toContain('First');
        expect(host.querySelector('input[type=file]')).toBeTruthy();
        expect(host.textContent).not.toContain('Successfully imported');
    } finally {
        await act(() => root.unmount());
        host.remove();
    }
});

it.each(['before', 'after'])('retains the denial when a parallel reload fails %s the write response', async order => {
    proxyStore.publish({ config, providers: [pi], loading: false });
    const write = Promise.withResolvers<Response>();
    const read = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('/state') ? read.promise : write.promise));
    const saving = expect(proxyStore.saveConfig(config)).rejects.toThrow();
    const refresh = proxyStore.refresh();
    if (order === 'before') {
        read.reject(new Error('offline'));
        await refresh;
    }
    write.resolve(new Response(null, { status: 403 }));
    await saving;
    read.reject(new Error('offline'));
    await refresh;
    expect(proxyStore.snapshot).toEqual({ ...initial, loading: false, error: 'proxyOwnerRequired' });
});

it.each(['config', 'import'])('does not let a late %s success affect a new draft after access returns', async action => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const pending = Promise.withResolvers<Response>();
    const state = fullState;
    const request = vi.fn(async (url: string) => (url.endsWith(`/${action}`) ? pending.promise : Response.json(state)));
    const click = async (label: string) => {
        const button = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === label);
        if (!button) throw new Error(`Missing ${label}`);
        await act(async () => button.click());
    };
    vi.stubGlobal('fetch', request);
    try {
        proxyStore.publish({ modalOpen: 'models' });
        await act(async () => root.render(<ModelsFooterProxyEntry active="en" t={t} />));
        if (action === 'config') {
            await click('Edit');
            await act(() => host.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.Switch}"]`)?.click());
            await click('Save');
        } else {
            const input = host.querySelector('input[type=file]');
            if (!input) throw new Error('Missing import control');
            Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify(config) }] });
            await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
        }
        expect(request.mock.calls.at(-1)?.[0].split('/').at(-1)).toBe(action);
        request.mockResolvedValueOnce(new Response(null, { status: 401 }));
        await act(() => proxyStore.refresh());
        expect(host.textContent).toContain('proxyOwnerRequired');
        request.mockResolvedValueOnce(Response.json({ ...state, config: { ...config, defaultTestUrl: 'https://target.test/recovered' } }));
        await act(() => proxyStore.refresh());
        await click('Add profile');
        expect(Array.from(host.querySelectorAll('input'), node => node.value)).toContain('https://target.test/recovered');
        expect(host.textContent).toContain('Save');
        await act(async () => pending.resolve(Response.json({ ...state, providers: [added] })));
        expect(host.textContent).toContain('Save');
        expect(proxyStore.snapshot.providers).toEqual([pi]);
        expect(host.textContent).not.toContain('importSuccess');
        expect(host.textContent).not.toContain('proxyOwnerRequired');
    } finally {
        await act(() => root.unmount());
    }
});

it('keeps owner denial until a successful current reload, not a late reply or a network failure', async () => {
    startWithSettings();
    const stale = Promise.withResolvers<Response>();
    const request = vi
        .fn<() => Promise<Response>>()
        .mockReturnValueOnce(stale.promise)
        .mockResolvedValueOnce(new Response(null, { status: 403 }))
        .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', request);
    const previous = proxyStore.refresh();
    await expect(proxyStore.importConfig(config)).rejects.toThrow();
    stale.resolve(Response.json(fullState));
    await previous;
    expect(proxyStore.snapshot.error).toBe('proxyOwnerRequired');
    await proxyStore.refresh();
    expect(proxyStore.snapshot).toEqual({ ...initial, loading: false, error: 'proxyOwnerRequired' });
});

it('does not send an import whose file was still being read when access was lost', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const file = Promise.withResolvers<string>();
    const request = vi.fn(async (_url: string) => Response.json(fullState));
    vi.stubGlobal('fetch', request);
    try {
        proxyStore.publish({ modalOpen: 'models' });
        await act(async () => root.render(<ModelsFooterProxyEntry active="en" t={t} />));
        const input = host.querySelector('input[type=file]');
        if (!input) throw new Error('Missing import control');
        Object.defineProperty(input, 'files', { value: [{ text: () => file.promise }] });
        await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
        request.mockResolvedValueOnce(new Response(null, { status: 403 }));
        await act(() => proxyStore.refresh());
        await act(() => proxyStore.refresh());
        await act(async () => file.resolve(JSON.stringify(config)));
        expect(request.mock.calls.some(([url]) => url.endsWith('/import'))).toBe(false);
    } finally {
        await act(() => root.unmount());
    }
});

it('drops a pending file read and sensitive state on connection reset even if the replacement GET fails', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const file = Promise.withResolvers<string>();
    const next = Promise.withResolvers<Response>();
    const request = vi.fn(async (_url: string) => Response.json(fullState));
    vi.stubGlobal('fetch', request);
    const plugin = mountPlugin();
    try {
        await vi.waitFor(() => expect(proxyStore.snapshot.providers).toEqual([pi]));
        proxyStore.publish({ modalOpen: 'models' });
        await act(async () => root.render(<ModelsFooterProxyEntry active="en" t={t} />));
        const input = host.querySelector('input[type=file]');
        if (!input) throw new Error('Missing import control');
        const text = vi.fn(() => file.promise);
        Object.defineProperty(input, 'files', { value: [{ text }] });
        await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
        expect(text).toHaveBeenCalledOnce();
        expect(profileSession.current.saving).toBe('transfer');
        expect(host.querySelectorAll(`button [data-testid="${TestId.Common.Loading}"]`)).toHaveLength(1);
        const owner = proxyStore.lifetime;
        request.mockReturnValueOnce(next.promise);
        await act(() => plugin.emit('connection/reset'));
        expect(proxyStore.lifetime).toBeGreaterThan(owner);
        expect(proxyStore.snapshot).toMatchObject({ loading: true, providers: [], config: initial.config });
        expect(profileSession.current.saving).toBe(false);
        expect(host.textContent).not.toContain('proxy.test');
        await expect(proxyStore.saveConfig(config)).rejects.toThrow();
        await act(async () => next.reject(new Error('offline')));
        expect(host.textContent).toContain('Failed to load proxy settings');
        expect(host.textContent).not.toContain('proxy.test');
        expect(host.querySelector('input[type=file]')).toBeNull();
        await act(() => proxyStore.refresh());
        expect(host.textContent).toContain('proxy.test');
        await act(async () => file.resolve(JSON.stringify(config)));
        expect(request.mock.calls.every(([url]) => url.endsWith('/state'))).toBe(true);
    } finally {
        await act(() => root.unmount());
        plugin.dispose();
    }
});

it.each(['config', 'bind', 'import'])('synchronously refuses another write while %s is in flight', async first => {
    startWithSettings();
    const delayed = Promise.withResolvers<Response>();
    const request = vi.fn(() => delayed.promise);
    vi.stubGlobal('fetch', request);
    const pending =
        first === 'config'
            ? proxyStore.saveConfig(config)
            : first === 'bind'
              ? proxyStore.bindProvider(pi.id, 'First')
              : proxyStore.importConfig(config);
    await expect(proxyStore.bindProvider(pi.id, 'Second')).rejects.toThrow();
    await expect(proxyStore.saveConfig(config)).rejects.toThrow();
    await expect(proxyStore.importConfig(config)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    delayed.resolve(Response.json(fullState));
    await pending;
    expect(proxyStore.snapshot.writing).toBe(false);
});

it('ignores a delayed denial after a more recent successful state read', async () => {
    startWithSettings();
    const pending = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('/bind') ? pending.promise : Response.json(fullState)));
    const write = proxyStore.bindProvider(pi.id, 'First');
    await proxyStore.refresh();
    pending.resolve(new Response(null, { status: 403 }));
    await expect(write).rejects.toThrow();
    expect(proxyStore.snapshot).toMatchObject({ error: null, config, providers: [pi] });
});

it('honours a newer denial even if an earlier write just succeeded', async () => {
    startWithSettings();
    const first = Promise.withResolvers<Response>();
    const second = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));
    const save = proxyStore.saveConfig(config);
    const profile = profiles[0];
    if (!profile) throw new Error('Missing test profile');
    const probe = proxyStore.testConnection({ ...profile, auth: { enabled: false, username: '', password: '' } });
    first.resolve(Response.json(fullState));
    await save;
    second.resolve(new Response(null, { status: 403 }));
    expect((await probe).ok).toBe(false);
    expect(proxyStore.snapshot).toEqual({ ...initial, loading: false, error: 'proxyOwnerRequired' });
});

it('ignores a stale read denial after a newer binding has been confirmed', async () => {
    startWithSettings();
    const pending = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('/state') ? pending.promise : Response.json(fullState)));
    const read = proxyStore.refresh();
    await proxyStore.bindProvider(pi.id, 'First');
    pending.resolve(new Response(null, { status: 401 }));
    await read;
    expect(proxyStore.snapshot).toMatchObject({ error: null, config, providers: [pi] });
});

it.each(['first', 'repeat'])('accepts a current recovery read after a pending %s denial', async attempt => {
    startWithSettings();
    const earlier = Promise.withResolvers<Response>();
    const latest = Promise.withResolvers<Response>();
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    if (attempt === 'repeat') {
        request.mockResolvedValueOnce(new Response(null, { status: 401 }));
        await proxyStore.refresh();
    }
    request.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(latest.promise);
    const old = attempt === 'first' ? expect(proxyStore.saveConfig(config)).rejects.toThrow() : proxyStore.refresh();
    const current = proxyStore.refresh();
    earlier.resolve(new Response(null, { status: 403 }));
    await old;
    expect(proxyStore.snapshot.error).toBe('proxyOwnerRequired');
    latest.resolve(Response.json(fullState));
    await current;
    expect(proxyStore.snapshot).toMatchObject({ error: null, config, providers: [pi] });
});

it('explains owner denial even if the added provider card is unregistered', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
        'fetch',
        vi
            .fn()
            .mockResolvedValueOnce(Response.json({ ...fullState, providers: [added] }))
            .mockResolvedValueOnce(new Response(null, { status: 403 }))
    );
    const plugin = mountPlugin();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const render = () =>
        act(async () =>
            root.render(
                <>
                    {plugin.cards(added.settingsNs).map(Card => (
                        <Card
                            key={added.id}
                            provider={{ provider: added.id }}
                            configured
                            keyConfigured
                            t={t}
                            useTheme={select => select({ active: { colorScheme: 'light' } })}
                        />
                    ))}
                    <ModelsFooterProxyEntry active="en" t={t} />
                </>
            )
        );
    try {
        await vi.waitFor(() => expect(plugin.cards(added.settingsNs)).toHaveLength(1));
        await render();
        await act(async () => host.querySelector<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectTrigger}"]`)?.click());
        await act(async () =>
            document.querySelectorAll<HTMLButtonElement>(`[data-testid="${TestId.Common.SelectOption}"]`).item(1)?.click()
        );
        expect(proxyStore.snapshot.error).toBe('proxyOwnerRequired');
        await render();
        expect(host.textContent).toContain('proxyOwnerRequired');
        expect(host.querySelector(`[data-testid="${TestId.Common.SelectTrigger}"]`)).toBeNull();
    } finally {
        await act(() => root.unmount());
        host.remove();
        plugin.dispose();
    }
});

it('does not treat an incomplete reload during a denied write as confirmed access', async () => {
    startWithSettings();
    const pending = Promise.withResolvers<Response>();
    vi.stubGlobal(
        'fetch',
        vi
            .fn()
            .mockReturnValueOnce(pending.promise)
            .mockResolvedValueOnce(Response.json({ ok: true }))
    );
    const save = proxyStore.saveConfig(config);
    await proxyStore.refresh();
    pending.resolve(new Response(null, { status: 403 }));
    await expect(save).rejects.toThrow();
    expect(proxyStore.snapshot.error).toBe('proxyOwnerRequired');
});

it.each([{ ok: true }, { ok: true, config: { profiles: [], providerBindings: {} } }, { ok: true, config }])(
    'does not restore access from an incomplete state reply %#',
    async data => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValueOnce(new Response(null, { status: 401 }))
                .mockResolvedValueOnce(Response.json(data))
        );
        await proxyStore.refresh();
        await proxyStore.refresh();
        expect(proxyStore.snapshot.error).toBe('proxyOwnerRequired');
    }
);

const conflict = {
    host: 'pi.test',
    appliedProfileId: 'First',
    appliedProfileName: 'First',
    providers: [
        { providerId: pi.id, providerName: pi.name, profileId: 'First', profileName: 'First' },
        { providerId: added.id, providerName: added.name, profileId: null, profileName: 'Direct' }
    ]
};

it.each([
    { config: { ...config, profiles: [{}] } },
    { config: { ...config, profiles: [{ ...profiles[0], protocol: 'ftp' }] } },
    { config: { ...config, profiles: [{ ...profiles[0], auth: null }] } },
    { config: { ...config, profiles: [{ ...profiles[0], auth: { ...profiles[0]?.auth, password: 'private-fragment' } }] } },
    { config: { ...config, providerBindings: { deepseek: false } } },
    { providers: [null] },
    { providers: [{ ...pi, hosts: [42] }] },
    { conflicts: [{ ...conflict, providers: [null] }] },
    { routes: { 'pi.test': null } }
])('keeps a 403 until a valid snapshot replaces damaged state %#', async damaged => {
    const recovered = {
        ...fullState,
        config: { ...config, providerBindings: { deepseek: 'First', added: null } },
        providers: [pi, { ...added, hosts: pi.hosts }],
        conflicts: [conflict],
        routes: { 'pi.test': 'First' }
    };
    const request = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 403 }))
        .mockResolvedValueOnce(Response.json({ ...fullState, ...damaged }))
        .mockResolvedValueOnce(Response.json(recovered));
    vi.stubGlobal('fetch', request);
    await proxyStore.refresh();
    await proxyStore.refresh();
    expect(proxyStore.snapshot).toEqual({ ...initial, loading: false, error: 'proxyOwnerRequired' });
    await expect(proxyStore.saveConfig(config)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
    await proxyStore.refresh();
    expect(proxyStore.snapshot).toMatchObject({ error: null, config: recovered.config, conflicts: [conflict] });
});

it('reports only current failures with fixed operation codes and never includes the request or reply', async () => {
    startWithSettings();
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const late = Promise.withResolvers<Response>();
    const request = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ ok: false, error: 'private reply' }, { status: 400 }))
        .mockRejectedValueOnce(new Error('private export'))
        .mockResolvedValueOnce(Response.json({ ok: true, failureReason: 'private test' }))
        .mockReturnValueOnce(late.promise);
    vi.stubGlobal('fetch', request);
    await expect(proxyStore.importConfig(config, { password: 'private password' })).rejects.toThrow();
    await expect(proxyStore.exportConfig({ password: 'secret' })).rejects.toThrow();
    await proxyStore.testConnection({
        id: 'test',
        name: 'private name',
        protocol: 'http',
        host: 'private.test',
        port: 8080,
        ignoreSslErrors: false,
        auth: { enabled: false }
    });
    const pending = proxyStore.saveConfig(config);
    proxyStore.cancelRefresh();
    late.reject(new Error('obsolete'));
    await expect(pending).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(4);
    expect(report.mock.calls).toEqual(
        [
            ['import', 'write_rejected'],
            ['export', 'request_failed'],
            ['test', 'invalid_response']
        ].map(([operation, errorCode]) => ['Proxy Provider: request failed', { event: 'proxy_request_failed', operation, errorCode }])
    );
});

it('keeps the last valid state on a damaged reload', async () => {
    proxyStore.publish({ config, providers: [pi], loading: false });
    vi.stubGlobal('fetch', async () => Response.json({ ...fullState, providers: [null] }));
    await proxyStore.refresh();
    expect(proxyStore.snapshot).toMatchObject({ error: 'Failed to load proxy settings', config, providers: [pi] });
});

it('rejects a damaged write reply without publishing it', async () => {
    startWithSettings();
    const request = vi.fn(async (_url: string) => Response.json({ ...fullState, providers: [null] }));
    vi.stubGlobal('fetch', request);
    const before = proxyStore.snapshot;
    await expect(proxyStore.saveConfig(config)).rejects.toThrow('Failed to save proxy configuration');
    expect(proxyStore.snapshot).toEqual({ ...before, error: 'Failed to load proxy settings' });
    await expect(proxyStore.saveConfig(config)).rejects.toThrow();
    expect(request.mock.calls.map(([url]) => url.split('/').at(-1))).toEqual(['config', 'state']);
    expect(proxyStore.snapshot.config).toBe(before.config);
    expect(proxyStore.snapshot.providers).toBe(before.providers);
});

it('keeps ordinary transport failures distinct from owner denial', async () => {
    proxyStore.publish({ config, providers: [pi] });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await proxyStore.refresh();
    expect(proxyStore.snapshot).toMatchObject({ error: 'Failed to load proxy settings', config, providers: [pi] });
});

it('removes owner settings when the new connection refuses access', async () => {
    proxyStore.publish({ modalOpen: 'models', config, providers: [pi], routes: { 'pi.test': 'First' } });
    vi.stubGlobal('fetch', async () => new Response('private transport detail', { status: 403 }));
    await proxyStore.refresh();
    expect(proxyStore.snapshot).toMatchObject({
        config: { profiles: [], providerBindings: {} },
        providers: [],
        routes: {},
        modalOpen: 'models',
        error: 'proxyOwnerRequired'
    });
});

it('ignores stale reads after a newer directory event and after unloading', async () => {
    const pending = Promise.withResolvers<Response>();
    const final = Promise.withResolvers<Response>();
    const refresh = vi.spyOn(proxyStore, 'refresh');
    const read = vi
        .fn<() => Promise<Response>>()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce(Response.json({ ...fullState, providers: [added] }))
        .mockReturnValueOnce(final.promise);
    vi.stubGlobal('fetch', read);
    const plugin = mountPlugin();
    try {
        plugin.emit('llm/adapters-updated');
        await refresh.mock.results[1]?.value;
        expect(plugin.cards(added.settingsNs)).toHaveLength(1);
        pending.resolve(Response.json({ ...fullState, providers: [pi] }));
        await refresh.mock.results[0]?.value;
        expect(proxyStore.snapshot.providers).toEqual([added]);
        plugin.emit('connection/reset');
        expect(proxyStore.snapshot).toEqual(initial);
        expect(refresh).toHaveBeenCalledTimes(3);
    } finally {
        plugin.dispose();
    }
    const unloaded = proxyStore.snapshot;
    expect(unloaded).toEqual(initial);
    final.resolve(Response.json({ ...fullState, providers: [official] }));
    await refresh.mock.results[2]?.value;
    expect(proxyStore.snapshot).toBe(unloaded);
});
