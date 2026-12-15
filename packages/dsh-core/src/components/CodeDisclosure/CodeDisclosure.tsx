import type { ReactNode } from 'react';
import styles from '../../theme/coreStyles.module.scss';

export interface CodeDisclosureProps {
    readonly code: string;
    readonly children?: ReactNode;
    readonly label?: string;
}

export function CodeDisclosure({ code, children, label = 'Показать пример кода' }: CodeDisclosureProps) {
    return (
        <details className={styles['dsh-code-disclosure']}>
            <summary>{label}</summary>
            {children}
            <pre>
                <code>{code}</code>
            </pre>
        </details>
    );
}
