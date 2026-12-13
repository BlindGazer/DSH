import { createRoot } from 'react-dom/client';
import { ensureCodexFooterStyles } from '../../src/client/features/settings/codexFooterStyles.ts';
import { HubDemo } from './HubDemo.tsx';

ensureCodexFooterStyles();
const root = document.getElementById('root');
if (!root) throw new Error('Missing demo root');
createRoot(root).render(<HubDemo />);
