## Русский

- OpenAI Hub запрашивает каталог с актуальной стабильной версией Codex, чтобы новые модели аккаунта появлялись без обновления плагина.

- В этом репозитории `/backlog-add` сохраняет задачи с вложениями, а `/backlog-plan` помогает согласовать их перенос в OpenSpec.

- Плагины DSH теперь можно установить из готовых архивов GitHub Releases без локальной сборки. Библиотеки также доступны в стабильном выпуске. Для тестирования изменений используйте архивы проверенной сборки PR.
- Router: исправлен доступ к правилам и навыкам проекта при запуске или возобновлении сессии.
- Proxy Provider: редактор профилей теперь явно подписывает поле тестового URL, а проверка соединения точнее объясняет причины ошибки, включая неверный URL, проблемы с сертификатом и отказ SOCKS5.
- OpenAI Hub: ошибки запросов к моделям теперь поясняют причину. Если обновление не удалось, Hub показывает уведомление и сохраняет последние известные лимиты и баланс, для которых нет новых данных. Безлимитные кредиты отображаются и без суммы баланса.
- Ссылка на тестовый пакет из PR больше не содержит SHA коммита. Пока версия в теге не меняется, по одному адресу доступна последняя успешно опубликованная сборка.
- Тестовый выпуск и стабильный релиз показывают двуязычное описание из того же коммита, из которого собраны пакеты.

## English

- OpenAI Hub requests the catalog using the latest stable Codex version so newly available account models can appear without a plugin update.

- In this repository, `/backlog-add` captures requests with attachments and `/backlog-plan` lets you approve how they become OpenSpec changes.

- Install DSH plugins from ready-to-use GitHub Releases archives without building locally. Libraries are also available in the stable release. To try changes, use archives from the verified PR build.
- Router: fixed access to project rules and skills when starting or resuming a session.
- Proxy Provider: the profile editor now labels the test URL field, and the connection test gives clearer reasons for failures, including an invalid URL, certificate problems, and SOCKS5 rejection.
- OpenAI Hub: model request errors now explain what went wrong. If a refresh fails, Hub shows a notification and keeps the last known limits and balance where no new data is available. Unlimited credits are displayed even without a balance amount.
- PR preview package URLs no longer include a commit SHA. While the tag version stays the same, the same URL serves the latest successfully published build.
- Preview and stable releases show bilingual notes from the same commit as their packages.
