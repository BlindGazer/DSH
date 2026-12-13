import { RouterView } from '../../src/client/app/RouterView.tsx';
import { translate } from './translate.ts';

export function RouterDemo() {
    return <RouterView sessionId="demo" locale="ru" t={translate} />;
}
