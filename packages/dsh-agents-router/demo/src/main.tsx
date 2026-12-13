import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import dshStyles from '../../../dsh-core/demo/src/dsh-github-styles.css?inline';
import { RouterDemo } from './RouterDemo.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing Router demo root');
ensureCoreStyles('router-demo-theme', dshStyles);
createRoot(root).render(<RouterDemo />);
