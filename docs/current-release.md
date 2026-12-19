## Русский

- Для новых версий Agents Router, Workspace Manager, OpenAI Hub, Proxy Provider и Logger нужен DSH 0.3.0-rc.2 или новее. Сохраните копию профиля и данных плагинов, обновите DSH, затем плагины. На более ранней версии DSH оставьте совместимые версии плагинов.
- Workspace Manager блокирует `edit` и `apply_patch` в подключённых каталогах только для чтения независимо от того, включён ли Agents Router.
- В Workspace Manager, Agents Router и OpenAI Hub убраны подсказки, которые повторяли подписи кнопок, пути каталогов и значения лимитов.
- В чате OpenAI Hub при наведении на индикатор снова показывает название лимита и оставшийся процент. Нажмите на индикатор, чтобы увидеть подробности.
- При обновлении Agents Router в том же профиле сохраняются общие настройки и настройки правил проекта. После изменения настроек изоляции инструкций создайте новую сессию: в старой могут остаться ранее загруженные инструкции и прежний список навыков.
- В Agents Router можно подключить один доверенный каталог инструкций к нескольким проектам по абсолютному пути. Если каталог временно недоступен, проверенные исключения сохраняются и при возобновлении сессии.
- Если исключить `.agents/` до создания чата, Agents Router скрывает навыки из этого каталога в меню `/` и блокирует их вызов. В этом проекте включенный навык из `agents/` имеет приоритет над одноименным глобальным навыком.
- Если автообновление лимитов включено, OpenAI Hub опрашивает аккаунт только на видимой странице с открытым окном аккаунта или чатом с его моделью. Встроенный каталог в Desktop и Web по-прежнему включает GPT-6.3 Astra.
- При сбое запроса к модели OpenAI Hub показывает в чате исходное сообщение провайдера без маскирования, даже если Logger не установлен. Если описания нет, Hub показывает статус HTTP вместо тела ответа. При ошибке разбора Hub не выводит сами аргументы инструмента. Перед отправкой снимка экрана проверьте текст ошибки. Обновлённый Logger маскирует распознанные секреты только в журнале, где также видны время, идентификатор запроса, этап, код ошибки и доступные сведения о сетевом сбое.
- В общих настройках Logger видны обязательные правила защиты данных. Logger маскирует распознанные секреты в тексте и сохраняет стек и вложенные причины ошибок. При нехватке места они сокращаются раньше основного сообщения.
- Logger добавляет время UTC с миллисекундами в поле `timestamp` каждой новой записи. Для новых записей OpenAI Hub используйте `timestamp` вместо `data.timestamp`.
- Если в папке навыка нет `SKILL.md`, Agents Router указывает в журнале путь относительно проекта вместо `undefined`.
- В журнале OpenAI Hub теперь виден результат сохранения настроек моделей и аккаунтов, даже если при сохранении DSH перезапустил плагин.
- После обновления сохраняются подключения каталогов, маршруты прокси, привязки аккаунтов, имена доступных моделей и настройки журнала.
- Тесты создают временные файлы в `.temp/tests` внутри репозитория и удаляют их после запуска. Ссылки на тестовые сборки PR теперь доступны в журнале задания `preview`.
- При проверке соединения Proxy Provider теперь отличает отказ прокси в авторизации (HTTP 407) от других ошибок подключения, в том числе для HTTPS.
- В настройках прокси провайдеры с назначенным профилем отображаются первыми и отмечены зелёной точкой, в том числе в результатах поиска.
- VS Code распознаёт внутренние импорты и типы сразу при открытии workspace.
- Для сборки из исходников закреплены Vite 8.4.2 и ignore 7.0.17. Чистая установка через `pnpm install` проходит без новых исключений из проверки возраста пакетов.

## English

- The new versions of Agents Router, Workspace Manager, OpenAI Hub, Proxy Provider and Logger require DSH 0.3.0-rc.2 or later. Back up your profile and plugin data, update DSH, then update the plugins. On an older DSH version, keep compatible plugin releases.
- Workspace Manager blocks `edit` and `apply_patch` in linked read-only directories with or without Agents Router.
- Workspace Manager, Agents Router and OpenAI Hub no longer show tooltips that repeat visible button labels, directory paths or quota values.
- Hovering over the OpenAI Hub indicator in chat once again shows the limit name and remaining percentage. Click the indicator for details.
- Upgrading Agents Router in the same profile preserves global settings and project rule settings. After changing instruction isolation settings, start a new session. The old session may retain previously loaded instructions and the old skill list.
- Agents Router can use one trusted instructions directory across multiple projects by absolute path. If the directory becomes temporarily unavailable, verified exclusions still apply when you resume the session.
- If you exclude `.agents/` before creating a chat, Agents Router hides skills from that directory in the `/` menu and blocks their invocation. In that project, an enabled skill in `agents/` takes precedence over a global skill with the same name.
- When automatic usage refresh is enabled, OpenAI Hub checks limits only on a visible page with the account dialog or a chat using one of its models open. The built-in catalog still includes GPT-6.3 Astra on both Desktop and Web.
- When a model request fails, OpenAI Hub shows the original provider message in chat without masking, even if Logger is not installed. If there is no description, Hub shows the HTTP status instead of the response body. Parsing errors no longer include the tool arguments. Check the message before sharing a screenshot. The updated Logger masks recognizable secrets only in the log, which also includes the time, request ID, stage, error code and available network details.
- Logger now shows mandatory masking rules in global settings. It masks recognizable secrets in text and records stack traces and nested causes. When space is limited, these are trimmed before the main message.
- Logger adds a UTC `timestamp` with millisecond precision to every new record. For new OpenAI Hub records, use `timestamp` instead of `data.timestamp`.
- When a skill folder has no `SKILL.md`, Agents Router logs its project-relative path instead of `undefined`.
- The OpenAI Hub log now shows the outcome of saving model and account settings even if DSH restarts the plugin during the save.
- The upgrade preserves linked directories, proxy routes, account references, custom names for available models and logging settings.
- Tests now create temporary files in `.temp/tests` inside the repository and remove them after each run. Find PR build links in the `preview` job log.
- Proxy Provider connection checks now distinguish proxy authentication failures (HTTP 407) from other connection errors, including for HTTPS.
- In proxy settings, providers with an assigned proxy profile appear first and have a green dot next to their name, including in search results.
- VS Code resolves internal imports and types as soon as you open the workspace.
- Source builds now pin Vite 8.4.2 and ignore 7.0.17. A clean `pnpm install` passes the package age check without new exceptions.
