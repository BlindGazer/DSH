import type { NotificationInput } from '../../src/index.ts';

export const loggerSample = {
    source: 'Logger',
    severity: 'success',
    title: { ru: 'Параметры логирования', en: 'Logging configuration' },
    message: { ru: 'Настройки логирования сохранены.', en: 'Logger settings saved.' }
} as const satisfies NotificationInput;

export const samples = [
    {
        source: 'Proxy Provider',
        severity: 'warning',
        title: { ru: 'Общий адрес api.deepseek.com', en: 'Shared host api.deepseek.com' },
        message: {
            ru: 'Проверьте маршруты для DeepSeek API и DeepSeek Account.',
            en: 'Check the routes for DeepSeek API and DeepSeek Account.'
        }
    },
    {
        source: 'Agents Router',
        severity: 'error',
        title: { ru: 'Нет ответа от сервера', en: 'No response from the server' },
        message: { ru: 'Не удалось загрузить настройки. Повторите попытку.', en: 'Could not load settings. Try again.' }
    },
    {
        source: 'Workspace Manager',
        severity: 'success',
        title: { ru: 'Рабочее пространство открыто', en: 'Workspace opened' },
        message: { ru: 'Папка Plugins открыта в VS Code.', en: 'Plugins opened in VS Code.' }
    },
    {
        source: 'OpenAI Hub',
        severity: 'info',
        title: { ru: 'Обновление моделей', en: 'Refreshing models' },
        message: {
            ru: 'До завершения обновления доступен прежний список.\n\nВыбранные модели сохранят свои имена и порядок. Новые модели появятся в настройках аккаунта. Чтобы изменить выбор, откройте раздел "Модели" и выберите нужный аккаунт.',
            en: 'The previous list is available until the refresh completes.\n\nSelected models will keep their names and order. New models will appear in the account settings. To change your selection, open Models and choose the account.'
        }
    }
] as const satisfies readonly NotificationInput[];

export const demoCopy = {
    ru: {
        gallery: 'Галерея компонентов',
        galleryDescription: 'Компоненты дизайн-системы в двух темах',
        themeCount: 'тем зарегистрировано в Core',
        language: 'English',
        dark: 'Темная тема',
        light: 'Светлая тема',
        heading: 'Общая очередь уведомлений',
        all: 'Пять плагинов',
        description:
            'Добавьте несколько сообщений и смените владельца очереди. Нажимайте Tab: общая карточка не должна закрывать активную кнопку.',
        owner: 'Сменить владельца',
        dialog: 'Открыть диалог',
        title: 'Уведомление в диалоге',
        hint: 'Добавьте сообщение и проверьте кнопки диалога и уведомления с помощью Tab и Shift+Tab. Escape закрывает только диалог.',
        mode: 'Тип сообщения',
        publish: 'Показать'
    },
    en: {
        gallery: 'Component gallery',
        galleryDescription: 'Design system components in two themes',
        themeCount: 'themes registered in Core',
        language: 'Русский',
        dark: 'Dark theme',
        light: 'Light theme',
        heading: 'Shared notification queue',
        all: 'Five plugins',
        description:
            'Add several messages and switch the queue owner. Press Tab to check that the shared card keeps the focused button visible.',
        owner: 'Switch owner',
        dialog: 'Open dialog',
        title: 'Notification in a dialog',
        hint: 'Add a message and use Tab and Shift+Tab to reach both sets of actions. Escape closes only the dialog.',
        mode: 'Message type',
        publish: 'Show'
    }
};
