import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import { DemoShell } from '../../../dsh-core/demo/shared/DemoShell.tsx';
import { proxyStore } from '../../src/client/app/proxyStore.ts';
import { createDemoBackend } from '../../test/fixtures/demoBackend.ts';
import { ProxyDemo } from './ProxyDemo.tsx';

const host = document.getElementById('root');
if (!host) throw new Error('Missing root');
const backend = createDemoBackend();
proxyStore.request = backend.request;
backend.show();
ensureCoreStyles();
createRoot(host).render(
    <DemoShell title="Proxy Provider">{({ locale, theme }) => <ProxyDemo locale={locale} theme={theme} backend={backend} />}</DemoShell>
);
