export const demoLabels = {
    ru: {
        scenario: 'Ответ сервера в демо',
        other: 'Другой плагин',
        back: 'Вернуться в Logger',
        finish: 'Завершить запись',
        examples: 'Открыть Logger заново',
        restart: 'Выберите пример запуска. Тестовые данные и черновик будут сброшены.',
        startup: {
            normal: 'Исходные данные',
            longName: 'Длинное имя плагина',
            unc: 'Сетевой рабочий каталог',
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
            pathRejected:
                'Измените только лимит или укажите D:/logs. Сохраните и проверьте ошибку под полем каталога. Выберите обычный ответ и повторите сохранение.',
            delayedCleanup:
                'Введите D:/logs, нажмите "Сохранить" и "Сменить". Откройте другой плагин. Завершите запись до или после возврата в Logger.',
            delayedFailure: 'Измените лимит и сохраните. Перейдите к другому плагину и завершите запись до или после возврата в Logger.',
            incompleteRead: 'Перезагрузите настройки. Для повтора выберите обычный ответ и нажмите "Перезагрузить".',
            incompleteSave: 'Измените лимит и сохраните. После неполного ответа верните обычный режим и повторите сохранение.',
            incompletePreview:
                'Введите D:/logs и сохраните. В ответе не хватает списка файлов. Верните обычный режим и повторите проверку.',
            differentPreview: 'Введите D:/logs и сохраните. Сервер вернёт просмотр другого каталога. Окно подтверждения не откроется.',
            delayedPathRejected:
                'Измените лимит или каталог и сохраните. Перейдите к другому плагину, завершите запись и вернитесь к ошибке у поля каталога.',
            slow: 'Введите D:/logs, сохраните и сразу измените путь. Для нового пути потребуется новая проверка.',
            cleanup: 'Укажите новый каталог, например D:/logs. Нажмите "Сохранить", проверьте списки файлов и нажмите "Сменить".'
        },
        normal: 'Обычный',
        readError: 'Ошибка перезагрузки',
        saveError: 'Ошибка сохранения',
        conflict: 'Конфликт при сохранении',
        previewUnavailable: 'Сервис проверки каталога недоступен',
        pathRejected: 'Отказ пути при записи',
        delayedCleanup: 'Смена каталога с паузой и ошибкой очистки',
        delayedFailure: 'Ошибка сохранения с паузой',
        incompleteRead: 'Неполный ответ при чтении',
        incompleteSave: 'Неполный ответ при сохранении',
        incompletePreview: 'Неполный ответ при проверке пути',
        differentPreview: 'Просмотр другого каталога',
        delayedPathRejected: 'Отказ пути с паузой',
        slow: 'Задержка ответа (2 с)',
        cleanup: 'Ошибка очистки после смены каталога'
    },
    en: {
        scenario: 'Demo server response',
        other: 'Other plugin',
        back: 'Back to Logger',
        finish: 'Finish saving',
        examples: 'Reopen Logger',
        restart: 'Choose a startup example. This resets the sample data and draft.',
        startup: {
            normal: 'Default data',
            longName: 'Long plugin name',
            unc: 'Network working directory',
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
            pathRejected: 'Change only the limit or enter D:/logs. Save and check the directory field error. Select Normal and save again.',
            delayedCleanup:
                'Enter D:/logs, click Save and Change. Open the other plugin. Finish saving before or after returning to Logger.',
            delayedFailure: 'Change the limit and save. Open the other plugin and finish saving before or after returning to Logger.',
            incompleteRead: 'Reload settings. Select Normal and click Reload to retry.',
            incompleteSave: 'Change the limit and save. After the incomplete response, select Normal and save again.',
            incompletePreview: 'Enter D:/logs and save. The response omits a file. Select Normal and retry the check.',
            differentPreview: 'Save D:/logs. The server will return a preview for another directory. No confirmation dialog will open.',
            delayedPathRejected:
                'Change the limit or directory and save. Open the other plugin, finish saving and return to the directory field error.',
            slow: 'Enter D:/logs, save and immediately edit the path. The new path requires another check.',
            cleanup: 'Enter a new directory such as D:/logs. Click Save, review both file lists and click Change.'
        },
        normal: 'Normal',
        readError: 'Reload failure',
        saveError: 'Save failure',
        conflict: 'Conflict on save',
        previewUnavailable: 'Directory check unavailable',
        pathRejected: 'Path rejected on save',
        delayedCleanup: 'Paused save with cleanup failure',
        delayedFailure: 'Paused save failure',
        incompleteRead: 'Incomplete read response',
        incompleteSave: 'Incomplete save response',
        incompletePreview: 'Incomplete preview response',
        differentPreview: 'Preview for another directory',
        delayedPathRejected: 'Paused directory rejection',
        slow: 'Delayed response (2 s)',
        cleanup: 'Cleanup failure after changing directory'
    }
};
