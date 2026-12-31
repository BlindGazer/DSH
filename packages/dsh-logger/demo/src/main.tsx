import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import { DemoShell } from '../../../dsh-core/demo/shared/DemoShell.tsx';
import { LoggerDemo } from './LoggerDemo.tsx';

ensureCoreStyles();
const root = document.getElementById('root');
if (!root) throw new Error('Missing demo root');
createRoot(root).render(<DemoShell title="Logger">{({ locale, theme }) => <LoggerDemo locale={locale} theme={theme} />}</DemoShell>);
