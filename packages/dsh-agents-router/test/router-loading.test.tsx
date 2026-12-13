import { TestId } from '@kalex/dsh-core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RouterView } from '../src/client/app/RouterView.tsx';
import { GlobalSettingsCard } from '../src/client/features/global-settings/GlobalSettingsCard.tsx';

describe('router loading states', () => {
    it('shows the shared loading indicator while router data is pending', () => {
        const markup = renderToString(<RouterView t={key => key} locale="en" sessionId="loading-session" />);

        expect(markup).toContain(`data-testid="${TestId.Common.Loading}"`);
        expect(markup).not.toContain('<style');
    });

    it('shows the shared loading indicator while global settings are pending', () => {
        const markup = renderToString(<GlobalSettingsCard t={key => key} />);

        expect(markup).toContain(`data-testid="${TestId.Common.Loading}"`);
        expect(markup).not.toContain('<style');
    });
});
