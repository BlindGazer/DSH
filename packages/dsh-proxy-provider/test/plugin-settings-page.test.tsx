import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import { ProxySettingsPage } from '../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { demoState } from './fixtures/demoBackend.ts';

describe('Proxy Plugin Manager settings page', () => {
    it('renders only the package page even without a DSH form', () => {
        const previous = proxyStore.snapshot;
        proxyStore.publish({ ...demoState(), loading: false });
        try {
            const markup = renderToString(<ProxySettingsPage view="page" active="en" t={key => key} />);
            expect(markup).not.toContain('Interface language');
            expect(markup).toContain('aria-label="Proxy settings"');
            expect(markup).not.toContain('<h2');
            expect(markup).toMatch(
                /data-profile-actions[^>]*><h3[^>]*>Profiles<span[^>]*>2<\/span><\/h3>.*>Import<\/button>.*>Export<\/button>.*>Add profile<\/button>.*Studio EU/
            );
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
