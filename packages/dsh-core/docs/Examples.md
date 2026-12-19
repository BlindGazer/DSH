# Примеры компонентов

Библиотека не добавляет экран в DSH. Чтобы посмотреть компоненты локально, выполните `pnpm install` и `pnpm demo-core` из корня монорепозитория. Откройте адрес из вывода Vite. Для первого запуска без кэша стилей нужен доступ к GitHub.

В браузерном приложении вне DSH загрузите стили перед монтированием React. Поместите кнопку внутрь корня `.dsh-core-root` с атрибутом `data-theme`, чтобы она унаследовала переменные темы.

```tsx
import { Button, ensureCoreStyles, useEffectiveTheme } from '@kalex/dsh-core';

ensureCoreStyles();

export function SaveButton() {
    const theme = useEffectiveTheme();
    return (
        <div className="dsh-core-root" data-theme={theme}>
            <Button onClick={() => console.log('save')}>Сохранить</Button>
        </div>
    );
}
```

В DSH оберните компонент в `withDshTheme` один раз при регистрации слота. В режиме `auto` Core использует `active.colorScheme` оболочки без наблюдения за DOM. Явная тема имеет приоритет. Стили Core подключите через `meta().stylesheets` клиентской сборки.

```tsx
import { type DshResponsiveProps, useEffectiveTheme, withDshTheme } from '@kalex/dsh-core';

export const Toolbar = withDshTheme(function Toolbar({ useMediaQuery }: DshResponsiveProps) {
    const theme = useEffectiveTheme();
    const narrow = useMediaQuery('(max-width: 580px)');
    return (
        <div className="dsh-core-root" data-theme={theme}>
            {narrow ? <details><summary>Помощь</summary>Описание команд</details> : <p>Описание команд</p>}
        </div>
    );
});
```

Для примера добавьте `theme` и `uiResponsive` в `inject` клиента, а `@deepseek-ai/dsh-client-ui-theme` и `@deepseek-ai/dsh-client-ui-responsive` в `dsh.client.inject` пакета. `useMobile()` определяет тип устройства, а не ширину окна. Если меняется только оформление, используйте CSS.

[Установка и команды](Setup.md) | [English](Examples_EN.md)
