# Демо Agents Router

Из корня репозитория после `pnpm install`:

```sh
pnpm demo-agents-router
```

Откройте локальный адрес из вывода Vite. Команда использует [стили DSH из демо Core](../../dsh-core/demo/README.md). При первом запуске нужен доступ к GitHub. При недоступности списка файлов используется готовый кэш Core.

## Режимы и примеры

В первом списке выберите режим, во втором - данные. Ссылку можно скопировать из адресной строки, например `/?mode=combined&example=long&theme=dark`.

- `router` - вкладки Router в области просмотра беседы. Примеры: `filled`, `long`, `loading`, `error`, `empty`. В демо автоопрос приостановлен, график показывает время тестовых данных. Кнопка обновления работает вручную.
- `core` - независимые вкладки и диалог Core без кода и стилей плагина.
- `combined` - те же вкладки и диалог. Прокрутите вниз до Router: он уже смонтирован в том же документе. Для сравнения вернитесь наверх и нажмите "Диалог Core". Сравнивайте область под панелью демо при одинаковом размере окна.
- `config` - форма на странице плагина. Измените интервал и нажмите шестерёнку: фокус вернётся к заголовку, ввод сохранится. `action` - действие отдельного компонента, открывающее окно. Для проверки влияния стилей прокрутите вниз до контрольного блока Core.
- `entries` - "Настройки: 3 входа". Измените интервал на странице, выберите "К панели Router" и нажмите шестерёнку. Фокус вернётся к форме. Затем нажмите "Скрыть форму" и откройте настройки любой шестерёнкой. После Escape нажмите "Показать форму": на странице останутся правки из окна.
- `slow-load` - загрузка настроек длится две секунды, сама панель Router доступна сразу. В `router` или `action` нажмите шестерёнку и закройте окно до окончания загрузки. Откройте его ещё раз и дождитесь формы. В `config` загрузка начинается при открытии страницы.
- Для всех трёх входов доступны `logging` (логирование включено), `load-error` (ошибка первой загрузки настроек), `save-error` (ошибка первой записи) и `saving` (запись длится две секунды). После ошибки загрузки нажмите "Повторить", после отказа записи сохраните ещё раз.
- В примере `incomplete` в первом ответе нет признака логирования. Нажмите "Повторить": логирование включено. Измените интервал и сохраните. В первом ответе на запись нет настроек, поэтому правки остаются в форме до повторного сохранения.

Смена режима или примера заново открывает страницу, чтобы стили и данные не остались от прошлого примера. "Сбросить пример" возвращает начальные данные. Тема (`light`, `dark`), язык (`lang=ru`, `lang=en`) и ширина панели (`width=360` или `width=770`) меняются без перезагрузки. Для наследования темы страницы оставьте "Авто". Пример: `/?mode=config&example=save-error&lang=en&theme=dark&width=360`.

Для проверки откройте "Правила и Skills", введите `keyboard` и раскройте найденное правило. На вкладке "Диагностика" проверьте путь `src/server/store.ts`. Шестерёнка "Настройки плагина" в шапке открывает глобальные настройки. Escape закрывает сначала список, затем окно и возвращает фокус. На вкладке памяти наведите указатель на значок информации у мягкого бюджета или перейдите к нему клавишей Tab.

В кэше Core нет файлов Montserrat. При их отсутствии браузер использует резервную гарнитуру из стилей DSH. Для парных снимков проверяйте фактический шрифт в одном и том же браузере.

Вкладки, фильтры и настройки отрисовывает сам Router. Сервер DSH не нужен: Vite только в демо заменяет запросы к плагину локальными ответами. Сохранение настроек, изменение рабочего набора и очистка журнала действуют в памяти до перезагрузки страницы. Ссылки на файлы не открывают рабочий проект.

## English: settings walkthrough

Run `pnpm demo-agents-router` from the repository root and open the URL printed by Vite. The demo uses the real components with synthetic, in-memory data, not a DSH profile. The initial Core style sync may need GitHub access. Reloading, changing mode or switching examples resets the data. Theme, language and width controls preserve the draft.

- `/?mode=config&lang=en&theme=dark&width=360` opens the narrow plugin page. Edit a value and use the gear to focus the same form. Reset defaults changes the draft only. Save, then change language to check the shared notification.
- `/?mode=action&lang=en` and `/?mode=router&lang=en` open the component actions and Router view. Use the gear and press Escape twice with a list open to return to the gear.
- `/?mode=entries&lang=en` shows all three entries together. Edit the interval, choose "Go to Router" and use the gear to focus the form. Choose "Hide form" and open either gear to continue editing in a dialog. Press Escape and choose "Show form" to see the same draft.
- With `&example=slow-load`, settings take two seconds to load, but the Router panel is available immediately. In `router` or `action`, use the gear, close the dialog while it is loading, then reopen it and wait for the form. In `config`, loading starts on page open.
- Append `&example=logging`, `&example=load-error`, `&example=save-error` or `&example=saving` for enabled logging, a one-off load or save failure, or a two-second write lock. Retry without reloading the page.
- With `&example=incomplete`, the first response omits the logging flag. Choose Retry to see logging enabled. Change the interval and save. The first save response omits the settings, so your edits stay in the form. Save again to confirm them.
