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

## Общая очередь

После регистрации словарей плагина один раз подключите вывод в `shell.overlay`, а не внутри страницы настроек. Используйте пространство имен своего словаря и уникальный ID слота. Возвращенная функция снимает регистрацию. Независимо собранные клиенты используют одну очередь в документе. Если первый клиент выгружается, следующий продолжает показ.

```tsx
import { type DshLocalizedClientContext, publishNotification, registerNotificationHost } from '@kalex/dsh-core';

export function connect(ctx: DshLocalizedClientContext) {
    return registerNotificationHost(ctx, 'example.settings', 'example.notifications');
}

export function refreshFailed() {
    publishNotification({
        source: 'Example',
        severity: 'error',
        message: { ru: 'Home: не удалось обновить список моделей.', en: 'Home: could not refresh models.' }
    });
}
```

Допустимые типы: `success`, `warning`, `error`, `info`. Для `source` и `message` передавайте строку для неизменного имени, пару переводов или функцию вида `locale => dictionaries[locale].refreshFailed`. Core сразу получает обе строки и не сохраняет функцию. Если клиент передал `title`, он входит в текст сообщения. Не передавайте необработанные ответы, секреты и содержимое черновика. Ошибки отдельных полей оставляйте рядом с полями.

В демо Core добавьте сообщения разных типов, нажмите "Сменить владельца", переключите язык и тему. Введите текст в поле "Сообщение в чате" внизу страницы. Откройте диалог, выберите сообщение и нажмите "Показать". При размерах окна 420 на 640 и 780 на 640 px проверьте Tab, Shift+Tab, "Ещё" и обе подсказки над карточкой. Escape закрывает диалог, но не уведомление. Вернитесь к полю: текст остаётся доступным для редактирования.

В демо Hub выберите "Ошибка каталога", откройте настройки Home и обновите список моделей. Переключите язык сочетанием Alt+L. Проверьте, что нижние кнопки окна доступны, а после Escape фокус вернулся на шестерёнку Home. Настройки тестового буфера находятся в разделе "Демо-буфер".

Копия появится в строке "Демо-буфер" без обращения к системному буферу. Включите "Отказ буфера" и задержку ответа. Нажмите копирование, смените язык и снова нажмите копирование. Счётчик обращений увеличится только на один. Снимите флажок задержки: выделится текст на текущем языке.

[Установка и команды](Setup.md) | [English](Examples_EN.md)
