/// <reference types="vite/client" />
import { ensureCoreStyles } from '@kalex/dsh-core';
import { createRoot } from 'react-dom/client';
import { DemoShell } from '../../../dsh-core/demo/shared/DemoShell.tsx';
import { startDemo } from './runtime.ts';
import { WorkspaceDemo } from './WorkspaceDemo.tsx';

ensureCoreStyles();
const container = document.getElementById('root');
if (!container) throw new Error('Missing demo container');
const runtime = startDemo();
const root = createRoot(container);
root.render(
    <DemoShell title="Workspace Manager">
        {({ locale, theme }) => <WorkspaceDemo runtime={runtime} locale={locale} theme={theme} />}
    </DemoShell>
);
import.meta.hot?.dispose(() => {
    root.unmount();
    runtime.dispose();
});
