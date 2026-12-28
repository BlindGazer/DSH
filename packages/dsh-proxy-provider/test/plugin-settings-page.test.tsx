import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { demoState } from '../demo/src/demoBackend.ts';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { ProxySettingsPage } from '../src/client/features/settings-modal/components/ProxySettingsPage.tsx';

describe('Proxy Plugin Manager settings page', () => {
    it('renders only the package page even without a DSH form', () => {
        const previous = proxyStore.snapshot;
        proxyStore.publish({ ...demoState(), loading: false });
        try {
            const markup = renderToString(<ProxySettingsPage view="page" active="en" t={key => key} />);
            expect(markup).not.toContain('Interface language');
            expect(markup).toContain('Proxy settings');
            expect(markup).toContain('Studio EU');
            expect(markup).not.toContain('Close');
            expect(
                renderToString(<ProxySettingsPage active="en" view="page" t={key => key} subject={{ pkg: { name: '@other/plugin' } }} />)
            ).toBe('');
            expect(renderToString(<ProxySettingsPage active="en" view="summary" t={key => key} />)).toBe('');
        } finally {
            proxyStore.publish(previous);
        }
    });
});
