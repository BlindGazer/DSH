export const demoLabels = {
    ru: {
        scenario: 'Ответ сервера в демо',
        examples: 'Открыть Logger заново',
        restart: 'Выберите пример запуска. Тестовые данные и черновик будут сброшены.',
        startup: {
            normal: 'Исходные данные',
            longName: 'Длинное имя плагина',
            readError: 'Ошибка при открытии',
            slow: 'Медленная загрузка'
        },
        steps: {
            normal: 'Раскройте строку плагина для настройки правил. Для пустой выдачи найдите debug-tools. Для ошибки пути укажите D:/Restricted/logs и сохраните.',
            readError:
                'Для повтора выберите обычный ответ и нажмите "Перезагрузить". Для ошибки с черновиком измените лимит и подтвердите перезагрузку в этом режиме.',
            saveError: 'Измените лимит и сохраните. После отказа выберите обычный ответ и повторите сохранение.',
            conflict: 'Измените лимит и сохраните. Проверьте черновик, затем нажмите "Перезагрузить".',
            previewUnavailable: 'Введите D:/logs и сохраните. Верните обычный ответ и повторите проверку.',
            slow: 'Введите D:/logs, сохраните и сразу измените путь. Для нового пути потребуется новая проверка.',
            cleanup: 'Укажите новый каталог, например D:/logs. Нажмите "Сохранить", проверьте списки файлов и нажмите "Сменить".'
        },
        normal: 'Обычный',
        readError: 'Ошибка перезагрузки',
        saveError: 'Ошибка сохранения',
        conflict: 'Конфликт при сохранении',
        previewUnavailable: 'Сервис проверки каталога недоступен',
        slow: 'Задержка ответа (2 с)',
        cleanup: 'Ошибка очистки после смены каталога'
    },
    en: {
        scenario: 'Demo server response',
        examples: 'Reopen Logger',
        restart: 'Choose a startup example. This resets the sample data and draft.',
        startup: {
            normal: 'Default data',
            longName: 'Long plugin name',
            readError: 'Initial load failure',
            slow: 'Slow loading'
        },
        steps: {
            normal: 'Expand a plugin to edit its rules. Search for debug-tools to see no matches. Save D:/Restricted/logs to see a path error.',
            readError:
                'Select Normal and click Reload to retry. To test a failed reload with a draft, change the limit and confirm reloading in this mode.',
            saveError: 'Change the limit and save. After the failure, select Normal and save again.',
            conflict: 'Change the limit and save. Check the draft, then click Reload.',
            previewUnavailable: 'Enter D:/logs and save. Select Normal and retry the check.',
            slow: 'Enter D:/logs, save and immediately edit the path. The new path requires another check.',
            cleanup: 'Enter a new directory such as D:/logs. Click Save, review both file lists and click Change.'
        },
        normal: 'Normal',
        readError: 'Reload failure',
        saveError: 'Save failure',
        conflict: 'Conflict on save',
        previewUnavailable: 'Directory check unavailable',
        slow: 'Delayed response (2 s)',
        cleanup: 'Cleanup failure after changing directory'
    }
};
