## Русский

### Настройки плагинов
- Настройки Logger теперь доступны только на странице плагина. Там можно настроить маскирование для всех плагинов или для каждого отдельно и перед сменой каталога проверить, какие файлы будут удалены, а какие сохранятся.
- Если Logger сохранил новый каталог, но не смог очистить прежний, он показывает отдельное предупреждение. Повторно сохранять настройки не нужно.
- В Proxy Provider страница плагина, вкладка "Модели" и карточки провайдеров используют один черновик. Перед сменой профиля или импортом можно сохранить изменения, отбросить их или остаться в редакторе.
- В списке маршрутов Proxy Provider по умолчанию видны провайдеры с доступными для выбора моделями. Поиск охватывает весь каталог независимо от фильтра.
- В Agents Router можно открыть общие настройки со страницы плагина или из самого маршрутизатора, не теряя введённые данные и не открывая второй редактор.
- Аккаунты OpenAI Hub доступны и на странице плагина, и в разделе "Модели". При переходе между ними сохраняются незавершённые правки. Если список не загрузился, можно повторить запрос без нового входа.
- Карточки OpenAI Hub показывают остаток по каждому лимиту аккаунта, в том числе часовому и суточному. Порядок моделей можно менять мышью или клавиатурой.
- В Workspace Manager права доступа показаны рядом с путями папок. В окне рабочей копии Git три режима расположены друг под другом, а при создании копии виден итоговый путь.

### Уведомления
- Пять плагинов используют общую очередь. Уведомления можно переключать без удаления и копировать весь текст сообщения. Workspace Manager сообщает об ошибке запуска VS Code, но не об успешном запуске.
- Сообщения об успехе и справочные сообщения видны 5 секунд, предупреждения и ошибки - 10. Отсчёт приостанавливается при наведении, фокусе внутри сообщения, выделении текста, ожидании копирования и на скрытой вкладке. Ошибки Logger и сообщения, которые не удалось скопировать, остаются до закрытия вручную.

## English

### Plugin settings
- Logger settings are now available only on the plugin page. You can configure masking globally or per plugin and see which files will be deleted or kept before changing the log directory.
- If Logger saves the new directory but cannot clean up the previous one, it shows a separate warning. You do not need to save the settings again.
- Proxy Provider shares one draft across the plugin page, the Models tab and provider cards. Before switching profiles or importing settings, you can save your changes, discard them or stay in the editor.
- By default, the Proxy Provider routing list shows providers with selectable models. Search covers the entire catalog regardless of the filter.
- You can open the global Agents Router settings from the plugin page or the router itself without losing your edits or opening a second editor.
- You can manage OpenAI Hub accounts on the plugin page and in Models. Switching between them preserves unfinished edits. If the list fails to load, you can retry without signing in again.
- OpenAI Hub account cards show the remaining quota for each limit, including hourly and daily limits. You can reorder models with the mouse or keyboard.
- Workspace Manager shows permissions next to folder paths. The Git worktree dialog lists the three modes vertically and shows the destination path when creating a worktree.

### Notifications
- All five plugins share one notification queue. You can cycle through messages without removing them and copy the full message text. Workspace Manager reports failed VS Code launches but no longer announces successful ones.
- Success and information messages stay visible for 5 seconds, warnings and errors for 10. The timer pauses while you hover over a message, focus a control inside it or select text, while copying is pending, and while the tab is hidden. Logger errors and messages that could not be copied stay visible until you dismiss them.
