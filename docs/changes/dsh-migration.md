## Русский

### Совместимость
- Минимальная версия DeepSeek Harness для Agents Router, Workspace Manager, Proxy Provider, OpenAI Hub и Logger повышена с 0.3.0-rc.2 в стабильном выпуске 1.1.2 до 0.4.0-rc.1.

### Workspace Manager — Папки и права доступа
- Штатный редактор DSH управляет названием и папками пространства. Соседняя команда "Права доступа" меняет только режим "Только чтение" дополнительных папок.
- При открытии окна прав подсказка не закрывает отметку основной папки. Экранным дикторам доступны путь к папке и состояние каждого переключателя.
- Подключения и ограничения привязаны к идентификатору пространства. При переносе сохраняются псевдонимы, описания и запреты записи. Если у прежнего пути несколько владельцев, перенос требует подтверждения.
- При включённой защите файловые инструменты DSH соблюдают сохранённый запрет записи даже после смены текущего каталога или назначения защищённой папки основной.

### Workspace Manager — Git и VS Code
- Плагин повторно проверяет папку проекта и выбранные файлы перед операциями Git и запуском VS Code. Если выбор устарел, действие останавливается.
- При неоднозначном владельце дерево Git не удаляется. Если регистрация изменилась после удаления дерева, она сохраняется, а пользователь получает предупреждение.

### Agents Router — Повтор запроса и диагностика
- В режиме `merge` Router повторно проверяет инструкции после подготовки истории в DSH и возвращает недостающие правила при повторе на том же шаге.
- Диагностика больше не сообщает об отсутствии совпадения, если путь подходит под фильтр глобального правила.

## English

### Compatibility
- The minimum DeepSeek Harness version for Agents Router, Workspace Manager, Proxy Provider, OpenAI Hub and Logger has increased from 0.3.0-rc.2 in stable release 1.1.2 to 0.4.0-rc.1.

### Workspace Manager — Folders and access permissions
- The built-in DSH editor manages the workspace name and folders. The adjacent "Access permissions" command changes only the "Read only" setting for additional folders.
- The main folder label is no longer obscured by a tooltip when the dialog opens. Each switch exposes its folder path and current state to assistive technology.
- Links and restrictions are tied to the workspace ID. Migration preserves aliases, descriptions and write restrictions. If the previous path has multiple owners, migration requires confirmation.
- With protection enabled, DSH file tools respect saved write restrictions even after the working directory changes or a protected folder becomes the main folder.

### Workspace Manager — Git and VS Code
- The plugin rechecks the project folder and selected files before Git operations and VS Code launches. A stale selection stops the action.
- Git worktree removal stops if ownership is ambiguous. If the registration changes after Git removes the worktree, the plugin keeps the registration and displays a warning.

### Agents Router — Request retries and diagnostics
- In `merge` mode, Router rechecks instructions after DSH prepares the conversation history and restores missing rules on a same-step retry.
- Diagnostics no longer report a mismatch when the path matches a global rule's filter.
