# Демо OpenAI Hub

Из корня репозитория после `pnpm install` запустите `pnpm demo-openai-hub` и откройте локальный адрес Vite. Установка плагина и запуск DSH не нужны. Остановка: Ctrl+C.

Страница использует настоящие компоненты, контроллер, переводы и стили Hub. Выбор модели и ответы сервера имитируются в памяти. У `Home` есть пятичасовой и недельный лимиты, две карты сброса с разными сроками. У `Work` только недельный лимит. Включены по 4 модели из 13. Вход, операции с аккаунтами и картами не обращаются к внешним службам. Не вводите реальные данные.

- В сценарии "Часовой и суточный лимиты" у Work осталось 10% часового лимита. У Home осталось 82% пятичасового и 68% суточного лимита. Оставьте у Home один лимит и проверьте, что в списке и настройках виден только пятичасовой лимит.
- Переключайте ширину, язык и тему над панелью. Начальные 540 пикселей относятся к самой панели без внешних отступов. При этой ширине полоса имеет размер 98 на 4 пикселя. При 539 и 360 пикселях показатели переходят под имя, а полоса сужается до 72 на 4. В узком окне браузера ширина ограничена доступным местом. Для проверки модальных окон меняйте размер самого окна.
- Нажмите "Измерить панель" после выбора ширины. Для каждого аккаунта появятся размеры полосы моделей и колец в пикселях, результат проверки компоновки и переполнения. От 540 пикселей замер также проверяет, что свободное место слева и справа от группы показателей одинаковое. Повторите замер после изменений.
- Откройте настройки через шестеренку, переименуйте запись или измените модели. Кнопка добавления открывает настоящую форму входа. Красная звездочка отмечает обязательный идентификатор поставщика. При открытии пустой формы ошибка не появляется.
- Для входа по коду нажмите "Завершить вход в демо" рядом с QR-кодом. Для входа по ссылке вставьте только `https://example.invalid/callback`. В сценарии "Повтор входа по ссылке" после первой попытки нажмите "Повторить", адрес повторно не нужен. В сценарии "Повторный вход Work" проверьте отмену и успешное завершение.
- В сценарии "Неизвестный результат сброса" выберите карту `Home` и подтвердите. Переименуйте ID и повторите сброс. Демо примет только тот же запрос по той же карте. В сценарии "Ошибка каталога" обновите модели вручную. При "Отказе при первой записи" попробуйте добавить аккаунт, переименовать его или сохранить модели. Проверьте причину под полем и исправьте значение.
- В сценарии "Сбой сохранения" первая попытка изменить настройки, удалить аккаунт или применить карту вызывает одно уведомление. Повторите действие без потери ввода. В сценарии "Аккаунт уже подключён" завершите вход с новым ID. После закрытия формы причина остаётся только в уведомлении.
- В редакторе моделей перетаскивайте строки за точки или нажимайте стрелки на этой кнопке. После сохранения обновите модели: появится `gpt-reserve`, а порядок, имена и выбор сохранятся. Нажмите "Квота в чате" и откройте индикатор. Для возврата нажмите "Вернуться к моделям".
- Смена сценария, лимитов и кнопка "Сбросить данные" восстанавливают исходные записи. Перезагрузка сбрасывает всю страницу.
- Нажмите "Показать уведомление". Отведите указатель и оставьте фокус вне карточки: ошибка исчезнет через 10 секунд. Предупреждения тоже видны 10 секунд, успех и информация - 5. При отказе демо-буфера сообщение нужно закрыть вручную.

Демо не проверяет загрузчик DSH, выбор модели в оболочке, сеть или хранение данных.

## OpenAI Hub demo

After `pnpm install`, run `pnpm demo-openai-hub` from the repository root. Open the local Vite URL. Stop with Ctrl+C. No DSH installation or credentials are needed. The demo uses the real Hub UI and controller with in-memory model selection and server responses. It does not test DSH loading, networking or persistence. Never enter real data.

- Switch language, theme and panel width. Start at 540 px, try 539 and 360 px, and click "Measure panel". At 540 px the bar measures 98 by 4 px. Below 540 px the indicators move to the second row and the bar measures 72 by 4 px. The readout checks alignment, bar and ring sizes and overflow. Resize the browser itself to check dialogs. Home has both quota windows and two reset cards; Work has a weekly quota only.
- Select "Hourly and daily limits". Work has 10% of its hourly quota left. Home has 82% of its 5-hour quota and 68% of its daily quota left. Switch Home to one limit and check that only the 5-hour limit appears in the list and settings.
- For device sign-in, use "Complete demo sign-in" beside the QR code. For browser sign-in, paste only `https://example.invalid/callback`. In "Retry browser sign-in", retry without entering the URL again. In "Sign in to Work again", check cancellation and completion.
- In "Unknown reset result", confirm one Home card, change its account ID, then retry. Only the original request and card are accepted. In "Catalog error", refresh models manually. "First save rejected" shows an inline error on the first add, rename or model save. Correct the field to proceed.
- In "Save failure", the first settings change, deletion or reset shows one error notification. Retry without losing the draft. In "Account already connected", complete sign-in with a new ID and close the dialog. The reason should appear only in the notification.
- Drag a grip or use the up and down arrow keys. Save and refresh models: `gpt-reserve` appears without losing order, names or selection. Open "Chat quota" and select the quota indicator, then return to models.
- Changing scenarios or limits and "Reset data" restore the sample accounts. Reload the page for a full reset.
- Click "Show notification". Keep the pointer and focus outside the card: the error disappears after 10 seconds. Warnings also last 10 seconds, success and info messages last 5. If the demo clipboard rejects a copy, dismiss the message manually.
