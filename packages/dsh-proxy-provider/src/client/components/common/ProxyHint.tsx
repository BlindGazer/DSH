import { OutlineIcon } from '@kalex/dsh-core';
import type { ReactNode } from 'react';
import { proxyClasses } from '../../app/proxyStyles.ts';

interface ProxyHintProps {
    readonly children: ReactNode;
    readonly warning?: boolean;
}

export function ProxyHint({ children, warning }: ProxyHintProps) {
    return (
        <div className={proxyClasses('alert', 'hint', warning ? 'alertWarn' : 'alertInfo')}>
            <OutlineIcon path="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v6M12 7v.5" />
            <div>{children}</div>
        </div>
    );
}
