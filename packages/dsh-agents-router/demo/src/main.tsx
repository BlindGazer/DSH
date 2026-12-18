import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import dshStyles from '../../../dsh-core/demo/src/dsh-github-styles.css?inline';
import { DemoPage } from './DemoPage.tsx';
import { applyTheme } from './options.ts';

const root = document.getElementById('root');
if (!root) throw new Error('Missing Router demo root');
applyTheme(new URLSearchParams(location.search).get('theme') === 'dark');
ensureCoreStyles('router-demo-theme', dshStyles);
createRoot(root).render(<DemoPage />);
