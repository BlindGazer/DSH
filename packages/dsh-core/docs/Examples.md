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

[Установка и команды](Setup.md) | [English](Examples_EN.md)
