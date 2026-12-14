// @vitest-environment jsdom
import { type DshSlotRegistrationOptions, type DshThemeProps, type DshTranslate, TestId } from '@kalex/dsh-core';
import { act, type FunctionComponent } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { apply, ModelsFooterProxyEntry } from '../src/client/app/index.tsx';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { ProxyPluginSettingsAction } from '../src/client/features/locale-settings/components/ProxyPluginSettingsAction.tsx';
import type { ProviderCardProxyEntryProps } from '../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ProxyTestId } from '../src/shared/constants/testId.ts';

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

function mountPlugin() {
    const effects: Array<() => void> = [];
    const slots = new Map<DshSlotRegistrationOptions, FunctionComponent<ProviderCardProxyEntryProps & DshThemeProps>>();
    const events = new Map<string, () => void>();
    const subscribe = (event: string, listener: () => void) => {
        if (events.has(event)) throw new Error(`Duplicate listener: ${event}`);
        events.set(event, listener);
        return () => events.delete(event);
    };
    apply({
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

afterEach(() => {
    proxyStore.publish(initial);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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
                ok: true,
                config: { ...config, providerBindings: { ...config.providerBindings, deepseek: null } },
                providers
            });
        }
        return delayRead ? stale.promise : Response.json({ ok: true, config, providers });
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
                    <ProxyPluginSettingsAction subject={{ pkg: { name: '@kalex/dsh-proxy-provider' } }} t={t} />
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
        const close = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Close');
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
            stale.resolve(Response.json({ ok: true, config, providers }));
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
    const started = Promise.withResolvers<void>();
    const delayed = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', (url: string) => {
        if (url.endsWith('/state')) return Response.json({ ok: true, config, providers: [added], routes: { 'added.test': 'First' } });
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
    delayed.resolve(Response.json({ ok: true, config, providers: [pi] }));
    await write;
    expect(proxyStore.snapshot.providers).toEqual([added]);
    expect(proxyStore.snapshot.routes).toEqual({ 'added.test': 'First' });
});

it('does not reload or publish a write response from a disposed plugin', async () => {
    const delayed = Promise.withResolvers<Response>();
    const request = vi.fn((_url: string) => delayed.promise);
    vi.stubGlobal('fetch', request);
    const before = proxyStore.snapshot;
    const write = proxyStore.bindProvider(official.id, 'First');
    proxyStore.cancelRefresh();
    delayed.resolve(Response.json({ ok: true, config, providers: [official] }));
    await write;
    expect(proxyStore.snapshot).toBe(before);
    expect(request.mock.calls.some(([url]) => url.endsWith('/state'))).toBe(false);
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
        .mockResolvedValueOnce(Response.json({ ok: true, providers: [added] }))
        .mockReturnValueOnce(final.promise);
    vi.stubGlobal('fetch', read);
    const plugin = mountPlugin();
    try {
        plugin.emit('llm/adapters-updated');
        await refresh.mock.results[1]?.value;
        expect(plugin.cards(added.settingsNs)).toHaveLength(1);
        pending.resolve(Response.json({ ok: true, providers: [pi] }));
        await refresh.mock.results[0]?.value;
        expect(proxyStore.snapshot.providers).toEqual([added]);
        plugin.emit('connection/reset');
        expect(refresh).toHaveBeenCalledTimes(3);
    } finally {
        plugin.dispose();
    }
    final.resolve(Response.json({ ok: true, providers: [] }));
    await refresh.mock.results[2]?.value;
    expect(proxyStore.snapshot.providers).toEqual([added]);
});
