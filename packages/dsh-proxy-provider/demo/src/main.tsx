import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import { DemoShell } from '../../../dsh-core/demo/shared/DemoShell.tsx';
import { startDemoProxy } from './demoProxy.ts';
import { ProxyDemo } from './ProxyDemo.tsx';

const host = document.getElementById('root');
if (!host) throw new Error('Missing root');
const backend = startDemoProxy();
ensureCoreStyles();
createRoot(host).render(
    <DemoShell title="Proxy Provider">{({ locale, theme }) => <ProxyDemo locale={locale} theme={theme} backend={backend} />}</DemoShell>
);
