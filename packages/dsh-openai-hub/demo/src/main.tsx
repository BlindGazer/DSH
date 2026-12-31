import { ensureCoreStyles, registerDshTheme } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import { startDemoProxy } from '../../../dsh-proxy-provider/demo/src/demoProxy.ts';
import { ocean } from './demoTheme.ts';
import { HubDemo } from './HubDemo.tsx';

startDemoProxy();
registerDshTheme(ocean);
ensureCoreStyles();
const root = document.getElementById('root');
if (!root) throw new Error('Missing demo root');
createRoot(root).render(<HubDemo />);
