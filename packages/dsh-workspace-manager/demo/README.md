# Демо Workspace Manager

В корне репозитория выполните `pnpm demo-workspace-manager` и откройте адрес из вывода Vite. Демо использует компоненты плагина и тестовые данные в памяти. Оно не запускает Git, VS Code и сессии DSH. Перезагрузка страницы сбрасывает все изменения.

- В меню пространства проверьте стрелки, Home, End, Enter и Escape. В окне прав измените ограничение дополнительной папки и верните его обратно. Для проверки ошибок выберите в списке "Пример" отказ при первой загрузке или записи. После отказа записи сначала загрузите права заново.
- Для новой сессии worktree выберите ветку через поиск, нажмите "Обзор" и задайте имя папки. В примере "Повтор открытия сессии" повторите открытие уже подготовленного дерева. Для удаления в основном репозитории сначала выберите дерево. В дополнительном дереве команды удаления worktree нет.
- На странице плагина выключите команду VS Code и проверьте меню. В общих настройках измените три переключателя и нажмите "Сохранить". Смена примера возвращает исходные папки и деревья, но сохраняет записанные настройки.
- Сравните окна при ширине панели 770 и 360 пикселей. Для проверки переносов выберите "Длинные пути и ветка". Язык и тему можно сменить над панелью.
- В примере "Заблокированное дерево" откройте готовое дерево `main`. Удалить его нельзя. В основном репозитории с доступными деревьями порядок соответствует DSH: после разделителя идёт удаление пространства, затем удаление worktree.

## English

Run `pnpm demo-workspace-manager` from the repository root and open the URL printed by Vite. The plugin components use in-memory examples. No Git commands, VS Code or DSH sessions are launched. Reload to reset all changes.

- Navigate the workspace menu with the arrows, Home, End, Enter and Escape. In Folder permissions, toggle the additional folder twice. Use Example to fail the first load or save. After a rejected write, reload permissions before editing again.
- For a new worktree session, search for a branch, choose Browse and enter a folder name. In "Retry opening a session", retry with the prepared worktree. Deleting requires a selection in the primary repository. A linked worktree has no worktree deletion command.
- Turn off the VS Code action on the plugin page and check the menu. Change the three general settings and choose Save. Changing examples resets folders and worktrees but keeps saved settings.
- Compare the dialogs at 770 and 360 pixels. Select "Long paths and branch" to check wrapping. Switch the language and theme above the panel.
- In "Locked worktree", open the existing `main` worktree. It cannot be deleted. When the primary repository has eligible worktrees, the menu follows DSH order: the separator, Delete workspace, then Delete worktree.
