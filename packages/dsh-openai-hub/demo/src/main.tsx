import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import { HubDemo } from './HubDemo.tsx';

ensureCoreStyles();
const root = document.getElementById('root');
if (!root) throw new Error('Missing demo root');
createRoot(root).render(<HubDemo />);
