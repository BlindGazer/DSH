# Демо Proxy Provider

Из корня репозитория с установленными зависимостями запустите `pnpm demo-proxy-provider` и откройте локальный адрес Vite. Остановка: Ctrl+C. Демо использует настоящие компоненты Proxy и Core, а сервер, каталог моделей, проверку соединения и файлы имитирует в памяти. Не вводите реальные логины или пароли. Демо не проверяет установку в DSH, сеть, шифрование и запись на диск.

Повторите действия в трёх местах:

1. На начальной странице плагина над списком компонентов.
2. В разделе "Карточки провайдеров" нажмите "Настройки прокси" под списком моделей.
3. Там же нажмите шестерёнку на карточке OpenAI Hub. После закрытия окна клавишей Escape фокус возвращается к вызвавшей его кнопке.

Кнопка "Модели" открывает окно напрямую. Язык, тему и ширину панели выберите до открытия окна. При ширине панели 780 или 360 px на форму остаётся 730 или 326 px с учётом рамки и отступов. Для диалогов меняйте ширину окна браузера. Список "Обычный вид" меняет сценарий и сбрасывает пример. Сначала выберите сценарий, затем в "Состоянии примера" включите один сбой до открытия окна. Он сработает только при следующей подходящей операции.

## Профили, маршруты и соединение

- Откройте окно с шестерёнки, нажмите Alt+R, затем "Повторить". Когда появятся профили, фокус перейдёт к кнопке "Добавить профиль". Нажмите Escape: фокус вернётся к шестерёнке того же провайдера. Повторите без восстановления доступа: фокус перейдёт к кнопке под списком моделей.
- Измените Studio EU. Пустое имя отмечается у поля. С "Ошибкой записи" сохранение вызывает одно уведомление, правки остаются. Повтор успешен без уведомления. До смены профиля или импорта выберите, что делать с правками. Alt+P убирает открытый профиль из сохранённых: причина видна в редакторе, введённый текст остаётся. Alt+R отзывает доступ и очищает черновик. Нажмите "Повторить" для восстановления доступа.
- Измените Studio EU, начните переход к Build network, нажмите Alt+2 и отбросьте правки. Выбранный профиль исчез. Отдельно нажмите Alt+1 в подтверждении удаления Studio EU. Профиль исчезает, подтверждение закрывается без записи.
- В "Маршрутах" смените профиль OpenAI Hub или выберите прямое подключение. Назначение проходит без уведомления. Сценарий "Ошибка привязки и сверка" показывает отказ и повторное чтение. Повторите назначение после сверки. Выберите "Конфликт", введите `qwen` и проверьте предупреждение вне списка. Отдельно включите "Ошибка каталога": видны все 45 провайдеров вместо трёх.
- Нажмите "Проверить соединение". В редакторе появятся TCP 18 мс и HTTP 200 за 86 мс. Отдельно проверьте пустой адрес прокси, неверный тестовый URL и сбои TCP, TLS и 407. Уведомлений нет.
- Удалите Studio EU: сначала отмените, затем подтвердите. Снято одно назначение OpenAI Hub. Удаление Build network без назначений проходит без уведомления. При общем адресе удаление назначения одного провайдера не отменяет маршрут другого.
- Откройте подтверждение удаления Studio EU и нажмите Alt+B. К OpenAI Hub добавится DeepSeek Account. Проверьте новый список и подтвердите удаление: снято два назначения.
- В "Состоянии примера" включите "Ошибка записи" и удалите Studio EU. После отказа можно повторить удаление. Для сравнения включите "Потеря ответа после записи" до открытия окна. Сервер применит запись, но не ответит. После сверки профиля в списке нет, подтверждение закрыто, сообщение не предлагает повторить удаление.
- Повторите "Потерю ответа после записи" отдельно для смены имени Studio EU, назначения Build network для OpenAI Hub и импорта пустого списка через "Выбор файла в демо". Проверьте новое имя в списке и черновике, новый маршрут и пустой список соответственно. В каждом случае одно сообщение о том, что сервер не подтвердил изменение. Не повторяйте запись без проверки.

## Импорт и экспорт

- В "Обычном виде" нажмите "Импорт" и введите любой вымышленный непустой пароль. Импортируются два профиля. "Неверный пароль импорта" показывает ошибку у поля и разрешает повтор.
- Выберите "Выбор файла в демо", затем "Импорт". Для "Защищённого файла" нажмите "Без учётных данных": данные из файла пропущены, но у Build network с тем же ID и включённой аутентификацией остаётся прежняя маска `d***o`. Повторите с пунктом "Защищённый файл с новым ID". Имя то же, но у нового профиля нет данных для входа. В обоих случаях появляется одно предупреждение. Для сравнения размеров строк без маски выберите "Файл без пароля": в этом примере аутентификация отключена.
- Отмена и Escape не отправляют запрос. "Повреждённый JSON", "Неверный формат", "Неполный профиль" и "Смешанные форматы учётных данных" показывают ошибку у импорта без запроса пароля и изменения профилей и назначений. "Ошибка чтения" даёт одно уведомление. В отличие от неполного профиля, "Пустой список профилей" корректно заменяет настройки пустым списком.
- Выберите "Неполный защищённый файл". У Build network в файле указано, что есть данные для входа, но самой записи нет. Ошибка появляется у импорта до запроса пароля. Профили и назначения не меняются. Для сравнения выберите "Защищённый файл" и введите вымышленный пароль.
- Выберите "Отзыв доступа при импорте" для потери прав во время чтения. Для потери прав после отправки запроса включите "Отзыв прав до ответа сервера" и подтвердите импорт или экспорт. Нажмите "Повторить" до ответа через 1,5 с. Старый результат не заменяет данные, не показывает успех и не запускает скачивание.
- Нажмите "Экспорт", затем "Экспортировать". Растёт только счётчик "Начато скачиваний" над примером. Включите "Ошибка импорта или экспорта" для отказа сервера или "Ошибка скачивания" для сбоя после ответа. Повторите действие в том же окне. Начало скачивания и отмена не создают уведомлений.

## Proxy Provider demo

With dependencies installed, run `pnpm demo-proxy-provider` from the repository root and open the local Vite URL. Stop with Ctrl+C. Real Proxy and Core components use an in-memory server, model catalog, connection checks and files. Use fictional input only. The demo does not test installation in DSH, networking, encryption or disk writes.

Repeat each flow on the initial plugin page above the components, in "Provider cards" using "Proxy settings" below the list, and from the gear on the OpenAI Hub card. Escape returns focus to the button that opened the dialog. "Models" is a shortcut to the dialog. Select language, theme and panel width before opening it. A 780 or 360 px panel leaves 730 or 326 px for the form after borders and padding. Resize the browser window to test dialogs. Changing the scenario via "Default view" resets the sample. Then expand "Example state" and select a failure before opening the dialog. It affects the next matching operation only.

### Profiles, routes and connection checks

- Open the dialog from a gear, press Alt+R and select "Retry". Once the profiles appear, focus moves to "Add profile". Press Escape to return to the same provider's gear. Repeat without restoring access: focus moves to the button below the model list.
- Edit Studio EU. A blank name produces a field error. With "Save failure", the first save shows one notification and keeps the draft. Retry silently. Switch profiles or import to choose what to do with edits. Alt+P removes the saved profile while keeping the draft and showing a local warning. Alt+R revokes access and clears the draft. Select "Retry" to restore access.
- Edit Studio EU, start switching to Build network, press Alt+2 and discard your edits. The target profile is gone. Separately, press Alt+1 while confirming deletion of Studio EU. The profile disappears, the confirmation closes and no write is sent.
- Change the OpenAI Hub route or select a direct connection. Success is silent. "Binding failure and reload" simulates a failed assignment followed by a refresh. Retry the assignment after the refresh. In "Conflict", search for `qwen` and check that the warning stays visible outside the list. "Catalog failure" shows all 45 providers instead of three.
- "Test connection" shows TCP 18 ms and HTTP 200 in 86 ms in the editor. Check an empty proxy host, invalid test URL, TCP, TLS and 407 failures separately. There are no notifications.
- Cancel, then confirm deleting Studio EU. The OpenAI Hub assignment is removed. Deleting the unassigned Build network is silent. Removing one provider assignment does not remove another provider's route for a shared host.
- Open the confirmation for Studio EU and press Alt+B. DeepSeek Account joins OpenAI Hub. Review the updated list and confirm to remove two assignments.
- Enable "Save failure" in "Example state" and delete Studio EU. Retry after the rejection. For comparison, select "Lost reply after write" before opening the dialog. The server applies the change without replying. The refresh shows the profile is gone, the confirmation closes and the message does not suggest retrying.
- Repeat "Lost reply after write" separately for renaming Studio EU, assigning Build network to OpenAI Hub and importing the empty list via "Demo file picker". Check the changed name in the list and draft, the new route and the empty list respectively. Each operation produces one message that the server did not confirm the change. Check before writing again.

### Import and export

- In "Default view", click "Import" and enter any nonempty fictional password. Two profiles are imported. "Wrong import password" shows a field error and allows a retry.
- Choose "Demo file picker", then "Import". For "Password-protected file", select "Skip credentials". This skips credentials in the file but keeps the saved mask `d***o` for Build network with the same ID and authentication enabled. Repeat with "Protected file with a new ID". The name is the same but the new profile has no credentials. Both paths show one warning. To compare rows without a mask, choose "File without a password": this example disables authentication.
- Cancel or press Escape without sending a request. "Broken JSON", "Invalid format", "Incomplete profile" and "Mixed credential formats" show local errors without asking for a password or changing profiles and assignments. "Read failure" produces one notification. Unlike an incomplete profile, "Empty profile list" is valid and replaces the settings with an empty list.
- Choose "Incomplete protected file". The file says Build network has credentials but omits the credential record. A local error appears before the password prompt. Profiles and assignments stay unchanged. For comparison, choose "Password-protected file" and enter a fictional password.
- "Revoke access during import" interrupts file reading. For an interruption after submission, enable "Revoke access before server reply" and confirm import or export. Retry before the reply arrives 1.5 seconds later. The late result must not replace data, announce success or start a download.
- Click "Export" and confirm. Only the "Downloads started" counter above the example changes. Use "Import or export failure" for a server error or "Download failure" for a failure after the response. Retry in the same dialog. Neither cancellation nor starting a download produces a notification.
