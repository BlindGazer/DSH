## Русский

### Совместимость

- Минимальная поддерживаемая версия DSH повышена с `0.2.2-rc.5` до `0.3.0-rc.2`.

### Agents Router — изоляция инструкций и навыков

- Исключение каталога `.agents/` теперь распространяется и на навыки: они скрываются из меню `/` и становятся недоступны для вызова.
- Включённые навыки проекта из каталога `agents/` имеют приоритет над одноимёнными глобальными навыками.
- При обновлении плагина сохраняются глобальные настройки и настройки правил проекта.

### Workspace Manager — защита каталогов

- Для подключённых каталогов в режиме «Только чтение» реализована независимая от Agents Router блокировка инструментов `edit` и `apply_patch`.

### OpenAI Hub — мониторинг лимитов

- Оптимизировано автоматическое обновление лимитов. Запросы выполняются только на видимой странице с открытым окном аккаунта или чатом, использующим одну из его моделей.

### Proxy Provider — управление прокси

- Провайдеры с назначенным профилем прокси отображаются первыми и выделяются цветовым индикатором, в том числе в результатах поиска.
- Проверка соединения теперь распознаёт ошибки авторизации прокси (HTTP 407) отдельно от других ошибок подключения, включая HTTPS.

### OpenAI Hub и Logger — диагностика ошибок и защита данных

- OpenAI Hub отображает в чате исходное сообщение об ошибке провайдера без маскирования и независимо от наличия Logger. При отсутствии описания отображается HTTP-статус.
- Расширена диагностика запросов: в журнале доступны идентификатор запроса, этап выполнения, код ошибки и сведения о сетевых сбоях.
- Logger автоматически маскирует распознанные секреты в журнале. Обязательные правила защиты данных доступны в глобальных настройках.
- Добавлено сохранение стека вызовов и вложенных причин ошибок с приоритетом основного сообщения при ограничении размера записи.
- Унифицирован формат временных меток: все новые записи содержат поле `timestamp` в UTC с точностью до миллисекунд, включая записи OpenAI Hub.

## English

### Compatibility

- The minimum supported DSH version has been raised from `0.2.2-rc.5` to `0.3.0-rc.2`.

### Agents Router — Instruction and Skill Isolation

- Excluding the `.agents/` directory now also excludes its skills, hiding them from the `/` menu and preventing their invocation.
- Enabled project skills from the `agents/` directory take precedence over global skills with the same name.
- Plugin updates preserve global settings and project rule settings.

### Workspace Manager — Directory Protection

- Linked read-only directories now block the `edit` and `apply_patch` tools independently of Agents Router.

### OpenAI Hub — Usage Monitoring

- Optimized automatic usage refresh. Requests are made only when the page is visible and either the account dialog or a chat using one of the account's models is open.

### Proxy Provider — Proxy Management

- Providers with an assigned proxy profile appear first and are marked with a color indicator, including in search results.
- Connection checks now distinguish proxy authentication failures (HTTP 407) from other connection errors, including HTTPS connections.

### OpenAI Hub and Logger — Error Diagnostics and Data Protection

- OpenAI Hub displays original, unmasked provider error messages in chat without requiring Logger. If no description is available, the HTTP status is displayed instead.
- Extended request diagnostics include the request ID, execution stage, error code and network failure details.
- Logger automatically masks recognizable secrets in logs. Mandatory data protection rules are available in global settings.
- Added support for recording stack traces and nested error causes while prioritizing the main error message when record size is limited.
- Standardized timestamps across all new log entries, including OpenAI Hub records, using the `timestamp` field in UTC with millisecond precision.
