import type { FunctionComponent } from 'react';
import { ShellTheme } from '../hooks/useEffectiveTheme.ts';
import type { DshThemeProps } from '../models/DshContext.ts';

// Оборачиваем компонент при регистрации, чтобы смена схемы не пересоздавала состояние слота.
export function withDshTheme<Props extends object>(Component: FunctionComponent<Props>) {
    return function ThemedSlot(props: Props & DshThemeProps) {
        const { useTheme } = props;
        const scheme = useTheme(snapshot => snapshot.active.colorScheme);
        return (
            <ShellTheme value={scheme}>
                <Component {...props} />
            </ShellTheme>
        );
    };
}
