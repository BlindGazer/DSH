## Русский

- Для новых версий Agents Router, Workspace Manager, OpenAI Hub, Proxy Provider и Logger нужен DSH 0.3.0-rc.1 или новее. Сохраните копию профиля и данных плагинов, обновите DSH, затем плагины. На DSH 0.2.2-rc.5 оставьте прежние версии.
- Workspace Manager блокирует `edit` и `apply_patch` в подключённых каталогах только для чтения независимо от того, включён ли Agents Router.
- При обновлении Agents Router в том же профиле сохраняются общие настройки и настройки правил проекта. После изменения настроек изоляции инструкций создайте новую сессию: в старой могут остаться ранее загруженные инструкции и прежний список навыков.
- Если исключить `.agents/` до создания чата, Agents Router скрывает навыки из этого каталога в меню `/` и блокирует их вызов. В этом проекте включенный навык из `agents/` имеет приоритет над одноименным глобальным навыком.
- Если автообновление лимитов включено, OpenAI Hub опрашивает аккаунт только на видимой странице с открытым окном аккаунта или чатом с его моделью. Встроенный каталог в Desktop и Web по-прежнему включает GPT-6.3 Astra.
- При сбое запроса к модели OpenAI Hub показывает в чате исходное сообщение провайдера без маскирования, даже если Logger не установлен. Если описания нет, Hub показывает статус HTTP вместо тела ответа. При ошибке разбора Hub не выводит сами аргументы инструмента. Перед отправкой снимка экрана проверьте текст ошибки. Обновлённый Logger маскирует распознанные секреты только в журнале, где также видны время, идентификатор запроса, этап, код ошибки и доступные сведения о сетевом сбое.
- В общих настройках Logger видны обязательные правила защиты данных. Logger маскирует распознанные секреты в тексте и сохраняет стек и вложенные причины ошибок. При нехватке места они сокращаются раньше основного сообщения.
- После обновления сохраняются подключения каталогов, маршруты прокси, привязки аккаунтов, имена доступных моделей и настройки журнала.
- Тесты создают временные файлы в `.temp/tests` внутри репозитория и удаляют их после запуска. Ссылки на тестовые сборки PR теперь доступны в журнале задания `preview`.
- При проверке соединения Proxy Provider теперь отличает отказ прокси в авторизации (HTTP 407) от других ошибок подключения, в том числе для HTTPS.
- VS Code распознаёт внутренние импорты и типы сразу при открытии workspace.
- В VS Code Biome форматирует код при сохранении без предупреждения о пересечении папок.

## English

- The new versions of Agents Router, Workspace Manager, OpenAI Hub, Proxy Provider and Logger require DSH 0.3.0-rc.1 or later. Back up your profile and plugin data, update DSH, then update the plugins. On DSH 0.2.2-rc.5, keep the previous versions.
- Workspace Manager blocks `edit` and `apply_patch` in linked read-only directories with or without Agents Router.
- Upgrading Agents Router in the same profile preserves global settings and project rule settings. After changing instruction isolation settings, start a new session. The old session may retain previously loaded instructions and the old skill list.
- If you exclude `.agents/` before creating a chat, Agents Router hides skills from that directory in the `/` menu and blocks their invocation. In that project, an enabled skill in `agents/` takes precedence over a global skill with the same name.
- When automatic usage refresh is enabled, OpenAI Hub checks limits only on a visible page with the account dialog or a chat using one of its models open. The built-in catalog still includes GPT-6.3 Astra on both Desktop and Web.
- When a model request fails, OpenAI Hub shows the original provider message in chat without masking, even if Logger is not installed. If there is no description, Hub shows the HTTP status instead of the response body. Parsing errors no longer include the tool arguments. Check the message before sharing a screenshot. The updated Logger masks recognizable secrets only in the log, which also includes the time, request ID, stage, error code and available network details.
- Logger now shows mandatory masking rules in global settings. It masks recognizable secrets in text and records stack traces and nested causes. When space is limited, these are trimmed before the main message.
- The upgrade preserves linked directories, proxy routes, account references, custom names for available models and logging settings.
- Tests now create temporary files in `.temp/tests` inside the repository and remove them after each run. Find PR build links in the `preview` job log.
- Proxy Provider connection checks now distinguish proxy authentication failures (HTTP 407) from other connection errors, including for HTTPS.
- VS Code resolves internal imports and types as soon as you open the workspace.
- Biome formats code on save in VS Code without warning about overlapping folders.
