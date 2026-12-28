// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { RoutingSection, type RoutingSectionProps } from '../src/client/features/routing/components/RoutingSection.tsx';

it('keeps assigned providers first and updates their dots when a filtered route changes', async () => {
    const props: RoutingSectionProps = {
        active: 'en',
        t: key => key,
        profiles: [
            {
                id: 'p',
                name: 'Office',
                protocol: 'http',
                host: 'proxy.test',
                port: 8080,
                auth: { enabled: false, hasCredentials: false, usernameMask: '' },
                ignoreSslErrors: false
            }
        ],
        providers: [
            { id: 'first', name: 'First', hosts: ['api.test'] },
            { id: 'second', name: 'Second', bindingId: 'legacy', hosts: ['api.test'] },
            { id: 'third', name: 'Third', hosts: [] },
            { id: 'fourth', name: 'Fourth', hosts: ['api.test'], custom: true }
        ],
        bindings: { first: null, legacy: 'p', third: 'removed', fourth: 'p' },
        conflicts: [],
        usedOnly: false,
        setUsedOnly: vi.fn(),
        routableProviders: new Set(),
        disabled: false,
        providerSearch: '',
        setProviderSearch: vi.fn()
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    const names = () => Array.from(host.querySelectorAll('strong'), node => node.textContent);
    const indicator = '[role="img"][aria-label="Proxy profile assigned"]';
    const marked = () =>
        Array.from(host.querySelectorAll('strong'))
            .filter(name => name.parentElement?.querySelector(indicator))
            .map(name => name.textContent);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    try {
        await act(() => root.render(<RoutingSection {...props} />));
        expect(names()).toEqual(['Second', 'Fourth', 'First', 'Third']);
        expect(marked()).toEqual(['Second', 'Fourth']);
        expect(host.querySelector('[title]')).toBeNull();
        const dot = host.querySelector(indicator)?.closest('button');
        if (!dot) throw new Error('Missing route indicator');
        await act(() => {
            dot.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
        });
        expect(document.body.textContent).toContain('Proxy profile assigned');
        await act(() => {
            dot.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
        });
        expect(document.body.textContent).not.toContain('Proxy profile assigned');

        await act(() => root.render(<RoutingSection {...props} providerSearch=" API.TEST " bindings={{ legacy: null, fourth: 'p' }} />));
        expect(names()).toEqual(['Fourth', 'First', 'Second']);
        expect(marked()).toEqual(['Fourth']);

        await act(() => root.render(<RoutingSection {...props} profiles={[]} />));
        expect(names()).toEqual(['First', 'Second', 'Third', 'Fourth']);
        expect(marked()).toEqual([]);
    } finally {
        await act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});
