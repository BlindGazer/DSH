// @vitest-environment jsdom
import * as core from '@kalex/dsh-core';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { ProviderCardProxyEntry } from '../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../src/client/features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsPage } from '../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { proxyDictionaries } from '../src/shared/constants/localizations/ProxyLocalization.ts';
import { ProxyTestId } from '../src/shared/constants/testId.ts';
import { demoState, initialConfig } from './fixtures/demoBackend.ts';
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
    request,
    root,
    setupSettingsEditor
} from './fixtures/settingsEditor.ts';

setupSettingsEditor();

const dict: Readonly<Record<string, string>> = proxyDictionaries.en;
const t: core.DshTranslate = (key, params) => (dict[key] ?? key).replace(/\{(\w+)\}/g, (part, k: string) => String(params?.[k] ?? part));
const card = () => get(byId(ProxyTestId.providerCard('openai-hub')));
const profile = (id: string) => get(`[data-profile=${id}]`);
const confirmation = () => {
    const dialog = Array.from(host.querySelectorAll(byId(core.TestId.Common.ModalCard))).at(-1);
    if (!dialog || get('h2', dialog).textContent !== 'Delete profile') throw new Error('Missing delete confirmation');
    return dialog;
};

async function assign(scope: HTMLElement) {
    await act(() => get(byId(core.TestId.Common.SelectTrigger), scope).click());
    await act(() => document.querySelectorAll<HTMLButtonElement>(byId(core.TestId.Common.SelectOption)).item(2).click());
}

async function open(entry: 'page' | 'models' | 'card') {
    const publish = vi.spyOn(core, 'publishNotification');
    await act(async () =>
        root.render(
            <>
                <core.NotificationHost locale="en" />
                {entry === 'page' ? (
                    <ProxySettingsPage view="page" active="en" t={t} />
                ) : (
                    <>
                        <ModelsFooterProxyEntry active="en" t={t} />
                        <ProviderCardProxyEntry provider={{ provider: 'openai-hub' }} configured keyConfigured t={t} />
                    </>
                )}
            </>
        )
    );
    if (entry !== 'page') await click('Proxy settings', entry === 'card' ? card() : get(byId(ProxyTestId.FooterBar)));
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    expect(publish).not.toHaveBeenCalled();
    return publish;
}

describe.each(['page', 'models', 'card'] as const)('Proxy profile events (integration through %s)', entry => {
    it('keeps invalid fields and deletion guards local, reports a failed write once and retries silently', async () => {
        const publish = await open(entry);
        await click('Edit', profile('studio'));
        await enter(input(), '');
        await click('Save');
        expect(input().closest('label')?.textContent).toContain('Profile Name is required.');
        await enter(input(), 'Draft');
        await click('Delete', profile('studio'));
        expect(editor().textContent).toContain('Save or cancel edits before deleting.');
        expect(calls('config')).toHaveLength(0);
        expect(publish).not.toHaveBeenCalled();

        backend.failNext('failSave');
        await click('Save');
        expect(input().value).toBe('Draft');
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ source: 'Proxy Provider', severity: 'error' }));
        expect(get('aside').textContent).toContain('Could not save the profile. Your draft is still here.');
        await click('Dismiss notification');
        await click('Save');
        expect(calls('config')).toHaveLength(2);
        expect(profile('studio').textContent).toContain('Draft');
        expect(publish).toHaveBeenCalledOnce();
    });

    it('keeps a missing profile draft without writing it back or silently replacing it', async () => {
        const publish = await open(entry);
        await click('Edit', profile('build'));
        await enter(input(), 'Draft');
        await act(() => backend.removeEditedProfile());
        expect(editor().textContent).toContain('This profile no longer exists.');
        expect(button('Save', editor()).disabled).toBe(true);
        await click('Edit', profile('studio'));
        expect(button('Save', prompt()).disabled).toBe(true);
        await click('Stay', prompt());
        expect(input().value).toBe('Draft');
        await click('Cancel', editor());
        expect(host.textContent).not.toContain('This profile no longer exists.');
        expect(calls('config')).toHaveLength(0);
        expect(publish).not.toHaveBeenCalled();
    });

    it('keeps TCP, TLS, HTTP and successful retry diagnostics in the editor', async () => {
        const publish = await open(entry);
        await click('Edit', profile('studio'));
        for (const [failure, result] of [
            ['failTcp', 'Could not connect to the proxy over TCP'],
            ['failTls', 'SSL / TLS certificate error'],
            ['failTest', 'Proxy authentication required (407)'],
            [undefined, 'TCP: 18 ms. HTTP response: 200 (86 ms)']
        ] as const) {
            backend.failNext(failure);
            await click('Test connection');
            expect(editor().textContent).toContain(result);
        }
        const address = input('input[placeholder="proxy.corp.local or 127.0.0.1"]');
        await enter(address, '');
        await click('Test connection');
        expect(address.closest('label')?.textContent).toContain('Valid proxy Host');
        expect(editor().textContent).not.toContain('HTTP response: 200');
        expect(calls('test')).toHaveLength(4);
        expect(calls('config')).toHaveLength(0);
        expect(calls('bind')).toHaveLength(0);
        expect(publish).not.toHaveBeenCalled();
    });

    it('reports only the failed deletion and the confirmed removal of assignments', async () => {
        const publish = await open(entry);
        await click('Delete', profile('studio'));
        expect(confirmation().textContent).toContain('OpenAI Hub');
        await click('Cancel', confirmation());
        expect(calls('config')).toHaveLength(0);
        await click('Delete', profile('build'));
        expect(host.querySelector('[data-profile=build]')).toBeNull();
        await click('Delete', profile('studio'));
        expect(publish).not.toHaveBeenCalled();

        backend.failNext('failSave');
        await click('Delete', confirmation());
        expect(profile('studio').textContent).toContain('Studio EU');
        expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBe('studio');
        expect(publish).toHaveBeenCalledOnce();
        expect(get('aside').textContent).toContain('Could not delete the profile. Try again.');
        await click('Dismiss notification');
        await click('Delete', confirmation());
        expect(calls('config')).toHaveLength(3);
        expect(proxyStore.snapshot.config.profiles).toHaveLength(0);
        expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBeNull();
        expect(get('aside').textContent).toContain('Profile deleted. Assignments removed: 1.');
        expect(publish.mock.calls.map(([event]) => event.severity)).toEqual(['error', 'success']);
    });
});

it.each(['page', 'models', 'card'] as const)('reports one failed route assignment and no success through %s', async entry => {
    const publish = await open(entry);
    if (entry === 'card') await act(() => get(byId(core.TestId.Common.ModalClose)).click());
    const scope = entry === 'card' ? card() : get(byId(ProxyTestId.Routes));
    request.mockResolvedValueOnce(new Response(null, { status: 400 }));
    await assign(scope);
    expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
    expect(get('aside').textContent).toContain(t('Failed to bind provider proxy'));
    expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBe('studio');
    await assign(scope);
    expect(calls('bind')).toHaveLength(2);
    expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBe('build');
    expect(publish).toHaveBeenCalledOnce();
});

it.each(['page', 'models', 'card'] as const)('does not invite a second assignment after losing a reply through %s', async entry => {
    const publish = await open(entry);
    if (entry === 'card') await act(() => get(byId(core.TestId.Common.ModalClose)).click());
    const reads = calls('state').length;
    request.mockImplementationOnce(async (url, init) => {
        await backend.request(url, init);
        throw new Error('lost reply');
    });
    await assign(entry === 'card' ? card() : get(byId(ProxyTestId.Routes)));
    expect(calls('bind')).toHaveLength(1);
    expect(calls('state')).toHaveLength(reads + 1);
    expect(proxyStore.snapshot.config.providerBindings['openai-hub']).toBe('build');
    expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
    expect(get('aside').textContent).toContain('The server did not confirm the route change.');
    expect(get('aside').textContent).not.toContain('Try again');
});

it('explains a missing destination after the user discards the previous draft', async () => {
    const publish = await open('page');
    await click('Edit', profile('studio'));
    await enter(input(), 'Draft');
    await click('Edit', profile('build'));
    await act(() => proxyStore.publish(demoState({ ...initialConfig, profiles: initialConfig.profiles.slice(0, 1) })));
    await click('Discard', prompt());
    expect(host.querySelector(byId(ProxyTestId.Editor))).toBeNull();
    expect(host.textContent).toContain('This profile no longer exists.');
    await click('Edit', profile('studio'));
    expect(host.textContent).not.toContain('This profile no longer exists.');
    expect(input().value).toBe('Studio EU');
    expect(publish).not.toHaveBeenCalled();
});

it('does not overwrite the snapshot if the profile disappeared while confirming deletion', async () => {
    const publish = await open('page');
    await click('Delete', profile('studio'));
    await act(() => proxyStore.publish(demoState({ ...initialConfig, profiles: initialConfig.profiles.slice(1), providerBindings: {} })));
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    expect(host.textContent).toContain('This profile no longer exists.');
    await act(() => proxyStore.refresh());
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    expect(host.textContent).not.toContain('This profile no longer exists.');
    await act(() => backend.removeProfile('studio'));
    expect(host.textContent).not.toContain('This profile no longer exists.');
    expect(calls('config')).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
});

it('refreshes the list before confirming a second assignment and keeps an unrelated draft', async () => {
    const publish = await open('page');
    await click('Edit', profile('build'));
    await enter(input(), 'Draft');
    await click('Delete', profile('studio'));
    expect(confirmation().textContent).not.toContain('DeepSeek Account');
    const previous = button('Delete', confirmation());
    await act(() => previous.focus());
    const providerBindings = { 'openai-hub': 'studio', 'deepseek-account': 'studio' };
    request.mockResolvedValueOnce(Response.json({ ok: true, ...demoState({ ...initialConfig, providerBindings }) }));
    await act(() => proxyStore.refresh());
    expect(confirmation().textContent).toContain('OpenAI Hub, DeepSeek Account');
    expect(confirmation().textContent).toContain(t('deleteAssignmentsChanged'));
    expect(document.activeElement === button('Cancel', confirmation())).toBe(true);
    await act(() => previous.click());
    expect(calls('config')).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
    await click('Delete', confirmation());
    expect(calls('config')).toHaveLength(1);
    expect(proxyStore.snapshot.config.providerBindings).toEqual({ 'openai-hub': null, 'deepseek-account': null });
    expect(input().value).toBe('Draft');
    expect(get('aside').textContent).toContain('Profile deleted. Assignments removed: 2.');
    expect(publish).toHaveBeenCalledOnce();
});

it('requests confirmation if the first binding arrives before a direct deletion', async () => {
    const publish = await open('page');
    const previous = button('Delete', profile('build'));
    const providerBindings = { 'openai-hub': 'studio', 'deepseek-account': 'build' };
    await act(() => {
        proxyStore.publish(demoState({ ...initialConfig, providerBindings }));
        previous.click();
    });
    expect(calls('config')).toHaveLength(0);
    expect(confirmation().textContent).toContain('DeepSeek Account');
    await click('Cancel', confirmation());
    expect(proxyStore.snapshot.config.providerBindings).toEqual(providerBindings);
    expect(publish).not.toHaveBeenCalled();
});

it('guards a stale confirm handler even when the binding changed to one with the same label', async () => {
    const publish = await open('page');
    await click('Delete', profile('studio'));
    const previous = button('Delete', confirmation());
    const state = demoState({ ...initialConfig, providerBindings: { replacement: 'studio' } });
    const providers = state.providers.map(p => (p.id === 'openai-hub' ? { ...p, bindingId: 'replacement' } : p));
    await act(() => {
        proxyStore.publish({ ...state, providers });
        previous.click();
    });
    expect(calls('config')).toHaveLength(0);
    expect(confirmation().textContent).toContain(t('deleteAssignmentsChanged'));
    await click('Cancel', confirmation());
    expect(proxyStore.snapshot.config.providerBindings).toEqual({ replacement: 'studio' });
    expect(publish).not.toHaveBeenCalled();
});

it('requires a fresh confirmation even after all assignments disappear', async () => {
    const publish = await open('page');
    await click('Delete', profile('studio'));
    await act(() => proxyStore.publish(demoState({ ...initialConfig, providerBindings: {} })));
    expect(confirmation().textContent).toContain(t('deleteUnassigned', { profile: 'Studio EU' }));
    expect(confirmation().textContent).not.toContain('OpenAI Hub');
    expect(calls('config')).toHaveLength(0);
    await click('Delete', confirmation());
    expect(calls('config')).toHaveLength(1);
    expect(host.querySelector('[data-profile=studio]')).toBeNull();
    expect(publish).not.toHaveBeenCalled();
});

it.each(['removed', 'unavailable', 'revoked'])('closes an unconfirmed deletion after reconciliation: %s', async outcome => {
    const publish = await open('page');
    await click('Delete', profile('studio'));
    request.mockImplementationOnce(async (url, init) => {
        await backend.request(url, init);
        throw new Error('offline');
    });
    if (outcome === 'unavailable') request.mockRejectedValueOnce(new Error('offline'));
    if (outcome === 'revoked') request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await click('Delete', confirmation());
    expect(calls('state')).toHaveLength(1);
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    if (outcome !== 'removed') await click('Retry');
    expect(host.querySelector('[data-profile=studio]')).toBeNull();
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    expect(calls('config')).toHaveLength(1);
    if (outcome === 'revoked') expect(publish).not.toHaveBeenCalled();
    else {
        expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
        expect(get('aside').textContent).toContain(t(outcome === 'removed' ? 'deleteUnconfirmed' : 'deleteUnknown'));
        expect(get('aside').textContent).not.toContain('Try again');
    }
});

it('closes the old confirmation even when a refreshed profile with the same ID remains after an unconfirmed deletion', async () => {
    const publish = await open('page');
    await click('Delete', profile('studio'));
    request.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await click('Delete', confirmation());
    expect(calls('state')).toHaveLength(1);
    expect(calls('config')).toHaveLength(1);
    expect(profile('studio').textContent).toContain('Studio EU');
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
    expect(get('aside').textContent).toContain(t('deleteUnknown'));
});

it('does not offer a retry while a newer read supersedes deletion reconciliation', async () => {
    const publish = await open('page');
    await click('Delete', profile('studio'));
    const reconciliation = Promise.withResolvers<Response>();
    const latest = Promise.withResolvers<Response>();
    request.mockImplementationOnce(async (url, init) => {
        await backend.request(url, init);
        throw new Error('offline');
    });
    request.mockReturnValueOnce(reconciliation.promise).mockReturnValueOnce(latest.promise);
    await click('Delete', confirmation());
    expect(calls('state')).toHaveLength(1);
    const refresh = proxyStore.refresh();
    await act(async () => reconciliation.resolve(Response.json({ ok: true, ...demoState() })));
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    expect(get('aside').textContent).toContain(t('deleteUnknown'));
    await act(async () => {
        latest.resolve(
            Response.json({ ok: true, ...demoState({ ...initialConfig, profiles: initialConfig.profiles.slice(1), providerBindings: {} }) })
        );
        await refresh;
    });
    expect(host.querySelector('[data-profile=studio]')).toBeNull();
    expect(host.querySelector(byId(core.TestId.Common.ModalCard))).toBeNull();
    expect(calls('state')).toHaveLength(2);
    expect(calls('config')).toHaveLength(1);
    expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error' }));
});

it('counts binding keys once even when several providers share the same binding', async () => {
    const publish = await open('page');
    const state = demoState({ ...initialConfig, providerBindings: { shared: 'studio', external: 'studio', other: 'build' } });
    const providers = state.providers.map(p => (p.id.startsWith('deepseek-') ? { ...p, bindingId: 'shared' } : p));
    await act(() => proxyStore.publish({ ...state, providers }));
    await click('Delete', profile('studio'));
    expect(confirmation().textContent).toContain('DeepSeek API, DeepSeek Account, external');
    await click('Delete', confirmation());
    expect(proxyStore.snapshot.config.providerBindings).toEqual({ shared: null, external: null, other: 'build' });
    expect(get('aside').textContent).toContain('Profile deleted. Assignments removed: 2.');
    expect(publish).toHaveBeenCalledOnce();
});

it.each(['save', 'test', 'delete', 'bind'])('does not publish a late %s result after access was revoked', async operation => {
    const publish = await open('page');
    const pending = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(pending.promise);
    if (operation === 'delete') {
        await click('Delete', profile('studio'));
        await click('Delete', confirmation());
    } else if (operation === 'bind') {
        await assign(get(byId(ProxyTestId.Routes)));
    } else {
        await click('Edit', profile('build'));
        await enter(input(), 'Draft');
        await click(operation === 'save' ? 'Save' : 'Test connection');
    }
    expect(request).toHaveBeenCalledOnce();
    await act(() => proxyStore.publish({ error: 'proxyOwnerRequired' }));
    expect(host.textContent).toContain('Only the DSH owner');
    await act(async () =>
        pending.resolve(operation === 'delete' ? Response.json({ ok: true, ...demoState() }) : new Response(null, { status: 400 }))
    );
    expect(host.querySelector(byId(ProxyTestId.Editor))).toBeNull();
    expect(publish).not.toHaveBeenCalled();
});
