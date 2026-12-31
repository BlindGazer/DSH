# Демо Agents Router

Из корня репозитория после `pnpm install`:

```sh
pnpm demo-agents-router
```

Откройте локальный адрес из вывода Vite. Команда использует [стили DSH из демо Core](../../dsh-core/demo/README.md). При первом запуске нужен доступ к GitHub. При недоступности списка файлов используется готовый кэш Core.

## Режимы и примеры

В первом списке выберите режим, во втором - данные. Ссылку можно скопировать из адресной строки, например `/?mode=combined&example=long&theme=dark`.

- `router` - вкладки Router в области просмотра беседы. Примеры: `filled`, `long`, `loading`, `error`, `empty`. В демо автоопрос по умолчанию приостановлен, график показывает время тестовых данных. Кнопка обновления работает вручную. Для опроса на видимой вкладке памяти добавьте `&poll=on`.
- `core` - независимые вкладки и диалог Core без кода и стилей плагина.
- `combined` - те же вкладки и диалог. Прокрутите вниз до Router: он уже смонтирован в том же документе. Для сравнения вернитесь наверх и нажмите "Диалог Core". Сравнивайте область под панелью демо при одинаковом размере окна.
- `config` - форма на странице плагина. Измените интервал и нажмите шестерёнку: фокус вернётся к выбору темы, ввод сохранится. После отказа загрузки шестерёнка ведёт к кнопке "Повторить". `action` - действие отдельного компонента, открывающее окно. Для проверки влияния стилей прокрутите вниз до контрольного блока Core.
- `entries` - "Настройки: 3 входа". Измените интервал на странице, выберите "К панели Router" и нажмите шестерёнку. Фокус вернётся к форме. Затем нажмите "Скрыть форму" и откройте настройки любой шестерёнкой. После Escape нажмите "Показать форму": на странице останутся правки из окна.
- `slow-load` - загрузка настроек длится две секунды, сама панель Router доступна сразу. В `router` или `action` нажмите шестерёнку и закройте окно до окончания загрузки. Откройте его ещё раз и дождитесь формы. В `config` загрузка начинается при открытии страницы.
- Для всех трёх входов доступны `logging` (логирование включено), `load-error` (ошибка первой загрузки настроек), `save-error` (ошибка первой записи) и `saving` (запись длится две секунды). Отказ даёт одно уведомление с названием операции. После ошибки загрузки нажмите "Повторить", после отказа записи проверьте правки и сохраните ещё раз. Сброс и успешная запись не добавляют уведомлений. Пока идёт запись, повтор и закрытие окна недоступны.
- В `/?mode=entries&example=saving` сохраните настройки на странице. Кнопка покажет "Сохранено" до следующей правки или сброса. Нажмите "Скрыть форму" и откройте настройки любой шестерёнкой. Окно останется открытым до новой успешной записи. После неё фокус вернётся на ту же шестерёнку. Повторите со второй кнопкой. Если скрыть форму и открыть окно во время записи, окно дождётся её результата без повторного запроса.
- В примере `incomplete` в первом ответе нет признака логирования. Нажмите "Повторить": логирование включено. Измените интервал и сохраните. В первом ответе на запись нет настроек, поэтому правки остаются в форме до повторного сохранения.

Смена режима или примера заново открывает страницу, чтобы стили и данные не остались от прошлого примера. "Сбросить пример" возвращает начальные данные. Тема (`light`, `dark`), язык (`lang=ru`, `lang=en`) и ширина панели (`width=360` или `width=780`) меняются без перезагрузки. Для наследования темы страницы оставьте "Авто". Пример: `/?mode=config&example=save-error&lang=en&theme=dark&width=360`.

Для проверки откройте "Правила и Skills", введите `keyboard` и раскройте найденное правило. Нажмите ссылку с путём. Вместо запуска редактора откроется окно с тестовым путём. Нажмите Escape. Для отказа откройте `/?mode=router&file=missing` и повторите переход. На вкладке "Диагностика" проверьте путь `src/server/store.ts`. В `/?mode=router&example=logging` выберите "Лог и Проект", скопируйте и очистите пример журнала. Результаты действий проекта остаются в панели и не попадают в общую очередь.

На вкладке "Лог и Проект" в `/?mode=router&example=logging` проверьте поле "Корень инструкций":

- Введите `../outside` и нажмите "Сохранить настройки проекта". Ошибка появится у поля без запроса. Исправьте путь на `agents`.
- Добавьте к адресу `&project=incomplete` и нажмите "Сохранить настройки проекта". На первую запись придёт неполный ответ. Проверьте, что форма не сообщает об успехе и позволяет повторить запись.
- Вместо этого добавьте `&project=slow-error`. Начните сохранение и за две секунды измените корень на `project-rules`. После отказа проверьте, что в поле осталось новое значение, и повторите сохранение.
- В `&project=external` введите `local` и нажмите "Обновить". Демо имитирует запись из другой сессии проекта. Останется `local`, но бюджет станет 21000, включатся логирование проекта и блокировка чтения корневых файлов. Сохраните и проверьте эти значения. Повторите с перезагрузкой страницы и верните `agents` до обновления: теперь корень должен измениться на `shared`.
- Добавьте `&poll=on&project=late-ack`. Введите `first`, включите логирование проекта и сохраните. За пять секунд до ответа верните `agents`, выключите логирование и перейдите на вкладку памяти. Вернитесь к проекту. Последние правки должны остаться без отметки об успехе до повторного сохранения.
- С `&poll=on&project=late-write` сохраните `first` и сразу перейдите на вкладку памяти. Демо на пять секунд подставляет промежуточную версию с выключенным логированием и бюджетом 21000. Вернитесь к проекту после записи: останутся `first`, включённое логирование и 32000, в том числе после обновления.
- Для проверки потери ответа добавьте `&poll=on&project=lost-ack` (HTTP 500) или `&poll=on&project=partial-ack` (неполный ответ). Введите `first`, переключите логирование проекта и сохраните. За пять секунд верните `agents` и исходное положение переключателя. После ошибки нажмите "Обновить" или откройте вкладку памяти и вернитесь. Останутся `agents` и исходное положение переключателя, а из другой сессии придут бюджет 21000 и выключенная категория событий. Повторите сохранение.

Для проверки чтения и диагностики в том же примере:

- Добавьте `&state=initial&retry=slow`. Первая загрузка неполная. Нажмите "Повторить": две секунды виден индикатор, затем фокус на кнопке обновления. При `&state=inactive` вместо повтора доступна перезагрузка маршрутизатора.
- На вкладке памяти с `&workset=busy` попробуйте убрать путь и сбросить рабочий набор. Обе операции в первый раз отклонены из-за занятой сессии, повтор доступен.
- С `&state=inactive` и без задержки нажмите Tab до перезагрузки маршрутизатора, затем Enter. Фокус вернётся на "Обновить", следующий Enter не откроет настройки. Проверьте также с `&retry=slow`.
- С `&state=initial&retry=slow&poll=on` нажмите "Повторить" на девятой секунде после ошибки. Следующая точка на графике появится через 3 с после успешного ответа, без второго запроса во время загрузки.
- Повторите в `/?mode=entries&example=logging&poll=on&state=initial&retry=slow`. До повтора сохраните на странице интервал 5 с. После ответа на графике одна точка, ещё через 5 с появится вторая.
- С `&state=inactive&poll=on&retry=lost-ack` на девятой секунде нажмите "Перезагрузить маршрутизатор". Опрос восстановит панель. Ещё через секунду появится сообщение об отсутствии подтверждения, но интервал останется 3 с. Нажмите "Обновить".
- Повторите сразу после открытия. После отказа оставьте фокус на кнопке перезагрузки. При автоматическом восстановлении он перейдёт на "Обновить". Если заранее перевести фокус за пределы Router, он там и останется.
- С `&audit=slow` или `&audit=slow-empty` откройте "Лог и Проект". Две секунды виден индикатор загрузки, затем текст или сообщение о пустом журнале. Если очистить журнал до ответа, загрузка остановится и старый текст не вернётся.
- С `&audit=both-errors` откройте "Лог и Проект" и за две секунды нажмите "Удалить логи сессии". Видны отказ удаления и индикатор, затем два отказа. Перейдите на вкладку памяти и обратно: журнал загружен, остался отказ удаления. Повторите удаление.
- С `&poll=on&state=logging&workset=busy&project=incomplete` измените корень инструкций, сохраните, перейдите на вкладку памяти и нажмите "Освободить". Видны две ошибки и интервал 10 с. После опроса останется только занятость сессии, интервал станет 3 с. Повторите освобождение и проверьте корень.
- Перейдите по ссылке правила с `&file=missing` и `&file=unavailable`. Панель различает недоступный файл и недоступную службу открытия. С `&file=slow` в течение двух секунд после нажатия выберите "Выйти из Router", затем "К панели Router". Отменённый запрос не открывает окно и не пишет ошибку в консоль.
- С `&project=incomplete&state=logging` введите `local`, сохраните и нажмите "Обновить". В ответе нет флага логирования. Ошибка остаётся в панели, логирование включено, повтор сохраняет `local` без потери флага.
- К `&project=lost-ack&poll=on` добавьте `&state=categories`. После ошибки записи перейдите на вкладку памяти. При первом опросе нет списка категорий, вместо сброса панели видна ошибка. Через 10 с опрос повторится. Проверьте правки и сохраните ещё раз.
- С `&audit=read-error` вместо пустого лога видна ошибка. Перейдите на другую вкладку и вернитесь. С `&audit=delete-error` первая очистка не проходит, текст остаётся доступным для копирования. Повторите удаление. В консоли проверьте названия операций и коды ошибок без данных проекта.

Шестерёнка "Настройки плагина" в шапке открывает глобальные настройки. Escape закрывает сначала список, затем окно и возвращает фокус. На вкладке памяти наведите указатель на значок информации у мягкого бюджета или перейдите к нему клавишей Tab.

В кэше Core нет файлов Montserrat. При их отсутствии браузер использует резервную гарнитуру из стилей DSH. Для парных снимков проверяйте фактический шрифт в одном и том же браузере.

Вкладки, фильтры и настройки отрисовывает сам Router. Сервер DSH не нужен: Vite только в демо заменяет запросы к плагину локальными ответами. Сохранение настроек, изменение рабочего набора и очистка журнала действуют в памяти до перезагрузки страницы. Ссылки на файлы не открывают рабочий проект.

## English: settings walkthrough

Run `pnpm demo-agents-router` from the repository root and open the URL printed by Vite. The demo uses the real components with synthetic, in-memory data, not a DSH profile. The initial Core style sync may need GitHub access. Reloading, changing mode or switching examples resets the data. Theme, language and width controls preserve the draft.

- `/?mode=config&lang=en&theme=dark&width=360` opens the narrow plugin page. Edit a value and use the gear to focus the theme selector in the same form. Reset defaults changes the draft only. Neither resetting nor saving successfully adds a notification.
- `/?mode=action&lang=en` and `/?mode=router&lang=en` open the component actions and Router view. Use the gear and press Escape twice with a list open to return to the gear.
- `/?mode=entries&lang=en` shows all three entries together. Edit the interval, choose "Go to Router" and use the gear to focus the form. Choose "Hide form" and open either gear to continue editing in a dialog. Press Escape and choose "Show form" to see the same draft.
- Add `&example=saving` to the three-entry demo. Save on the page: the button reads "Saved" until you edit or reset the draft. Choose "Hide form" and open either gear. The previous save does not dismiss the dialog. Save again: the dialog closes and focus returns to the same gear. Repeat with the other gear. If you hide the form and open the dialog during a save, it waits for the pending result without another request.
- With `&example=slow-load`, settings take two seconds to load, but the Router panel is available immediately. In `router` or `action`, use the gear, close the dialog while it is loading, then reopen it and wait for the form. In `config`, loading starts on page open.
- Append `&example=logging`, `&example=load-error`, `&example=save-error` or `&example=saving` for enabled logging, a one-off load or save failure, or a two-second write lock. Each failure produces one notification naming the operation. After a load failure the page gear focuses Retry. After a save failure, check your edits and save again. Change language while the error is visible to check its translation.
- With `&example=incomplete`, the first response omits the logging flag. Choose Retry to see logging enabled. Change the interval and save. The first save response omits the settings, so your edits stay in the form. Save again to confirm them.
- In `/?mode=router&lang=en&example=logging`, filter the rules by `keyboard`, expand the rule and follow its path. The dialog shows a sample path instead of opening an editor. Press Escape to return. Add `&file=missing` to simulate a missing file. Check `src/server/store.ts` in diagnostics, copy and clear the sample log, and save project settings. Results stay in the panel, not in shared notifications.

In `/?mode=router&lang=en&example=logging`, open "Log and Project" and check the "Instructions root" field:

- Enter `../outside` and select "Save project settings". The field shows an error without a request. Change the path to `agents`.
- Append `&project=incomplete` to the URL and select "Save project settings". The first response is incomplete. Check that the form does not report success and lets you retry.
- Append `&project=slow-error` instead. Start a save and change the root to `project-rules` within two seconds. When the write fails, check that the field still contains the new value and save again.
- With `&project=external`, enter `local` and select "Refresh" to simulate a change in another session. The root stays `local`, but the budget becomes 21000 and project logging and root file isolation turn on. Save and check the values. Reload and repeat, this time changing the root back to `agents` before refreshing. The root now updates to `shared`.
- Append `&poll=on&project=late-ack` to enable polling in the visible memory tab. Enter `first`, turn on project logging and save. During the five-second delay, revert to `agents`, turn logging off and switch to the memory tab. Return to the project. The latest edits should remain without a success message until you save again.
- With `&poll=on&project=late-write`, save `first` and immediately switch to the memory tab. For five seconds the demo exposes another version with logging off and a budget of 21000. Return after the write. Check that `first`, logging on and 32000 remain even after refreshing.
- Append `&poll=on&project=lost-ack` (HTTP 500) or `&poll=on&project=partial-ack` (incomplete reply). Enter `first`, toggle project logging and save. Within five seconds, restore `agents` and the original switch position. Once the error appears, select "Refresh" or visit the memory tab and return. Check that `agents` and the switch position remain, while the budget changes to 21000 and the Events category turns off as set by another session. Save again.

To check reads and diagnostics in the same example:

- With `&state=initial&retry=slow`, the first response is incomplete. Select "Retry". A loading indicator appears for two seconds, then focus moves to Refresh. With `&state=inactive`, use Reload Router instead.
- With `&workset=busy`, release a path and reset the workset on the memory tab. Both first attempts fail because the session is busy. Retry each operation.
- With `&state=inactive` and no delay, tab to Reload Router and press Enter. Focus returns to Refresh. Pressing Enter again does not open settings. Repeat with `&retry=slow`.
- With `&state=initial&retry=slow&poll=on`, select Retry nine seconds after the error. The next chart point appears three seconds after the successful response, without an overlapping request during loading.
- Repeat in `/?mode=entries&example=logging&poll=on&state=initial&retry=slow`. Save a five-second interval on the page before retrying. The chart shows one point after the response and a second point five seconds later.
- With `&state=inactive&poll=on&retry=lost-ack`, select Reload Router after nine seconds. Polling restores the panel. A second later, a message says the reload could not be confirmed. The interval stays at three seconds. Select Refresh.
- Repeat immediately after opening the page. Leave focus on Reload Router after the failure. When polling restores the panel, focus moves to Refresh. If you move focus outside Router before recovery, it stays there.
- With `&audit=slow` or `&audit=slow-empty`, open Log and Project. A loading indicator appears for two seconds, followed by the text or an empty log message. Clearing the log before the response stops loading and prevents stale text from returning.
- With `&audit=both-errors`, open Log and Project and select Delete session logs within two seconds. The deletion error appears alongside the indicator, followed by both errors. Switch to the memory tab and back: the log loads and the deletion error remains. Retry deletion.
- With `&poll=on&state=logging&workset=busy&project=incomplete`, change the instructions root, save, return to the memory tab and select Release. Both errors and a 10-second interval remain until the next poll. Then only the busy session message remains and the interval returns to three seconds. Retry Release and check your draft.
- Follow a rule link with `&file=missing` and `&file=unavailable` to distinguish a missing file from an unavailable file service. With `&file=slow`, select "Leave Router" within two seconds of clicking the link, then "Go to Router". The cancelled request opens no dialog and logs no error.
- With `&project=incomplete&state=logging`, enter `local`, save and select "Refresh". The response omits the logging flag. The panel shows an error and keeps logging on. Save again and check that both values remain.
- Add `&state=categories` to `&project=lost-ack&poll=on`. After the save error, switch to the memory tab. The first poll lacks log categories. The panel shows an error without resetting and retries after 10 seconds. Check your edits and save again.
- With `&audit=read-error`, an error appears instead of an empty log. Switch tabs and return. With `&audit=delete-error`, the first clear fails and the log is still available for copying. Retry deletion. Check the console for operation names and error codes without project data.
