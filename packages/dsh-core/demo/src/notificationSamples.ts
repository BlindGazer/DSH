import type { NotificationInput } from '../../src/index.ts';

export const loggerSample = {
    source: 'Logger',
    severity: 'error',
    manualDismiss: true,
    message: {
        ru: 'Не удалось сохранить настройки журналирования. Нет доступа к каталогу D:\\Projects\\Plugins\\diagnostics\\session-2026-12-29\\logs. Проверьте права записи.',
        en: 'Could not save logging settings. Access denied to D:\\Projects\\Plugins\\diagnostics\\session-2026-12-29\\logs. Check write permissions.'
    }
} as const satisfies NotificationInput;

export const samples = [
    {
        source: 'Proxy Provider',
        severity: 'warning',
        message: {
            ru: 'Импортировано профилей: 2. Данные для входа не перенесены. Перед проверкой соединения укажите их в настройках каждого профиля.',
            en: 'Imported 2 profiles without credentials. Enter the credentials in each profile before testing the connection.'
        }
    },
    {
        source: 'Agents Router',
        severity: 'error',
        title: { ru: 'Не удалось загрузить настройки.', en: 'Could not load settings.' },
        message: { ru: 'Сервер не ответил. Повторите попытку.', en: 'The server did not respond. Try again.' }
    },
    {
        source: 'OpenAI Hub',
        severity: 'success',
        message: { ru: 'Список моделей для аккаунта Home обновлён.', en: 'Model list for Home updated.' }
    },
    {
        source: 'OpenAI Hub',
        severity: 'info',
        title: 'Home',
        message: { ru: 'квоту сбрасывать не нужно.', en: 'no quota reset needed.' }
    }
] as const satisfies readonly NotificationInput[];

const workspaceSample = {
    source: 'Workspace Manager',
    severity: 'error',
    message: {
        ru: 'Не удалось открыть проект в VS Code. Проверьте, установлен ли редактор.',
        en: 'Could not open the project in VS Code. Check that the editor is installed.'
    }
} as const satisfies NotificationInput;

const [proxy, router, hub, info] = samples;
export const fivePlugins = [loggerSample, proxy, router, hub, workspaceSample];
export const fourTypes = [hub, workspaceSample, proxy, info];

export const demoCopy = {
    ru: {
        gallery: 'Галерея компонентов',
        galleryDescription: 'Компоненты дизайн-системы в двух темах',
        themeCount: 'тем зарегистрировано в Core',
        language: 'English',
        dark: 'Темная тема',
        light: 'Светлая тема',
        heading: 'Общая очередь уведомлений',
        logger: 'Ошибка Logger',
        composer: 'Сообщение в чате',
        types: 'Очередь: 4 типа',
        all: 'Пять плагинов',
        deny: 'Отказ буфера',
        delay: 'Задержать ответ буфера до снятия флажка',
        writes: 'Обращений к буферу',
        clipboard: 'Демо-буфер',
        description:
            'Успех и информация видны 5 секунд, предупреждения и ошибки - 10. Наведите указатель для паузы. Ошибку Logger и сообщение после отказа буфера закройте вручную.',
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
        logger: 'Logger error',
        composer: 'Chat message',
        types: 'Queue: 4 types',
        all: 'Five plugins',
        deny: 'Clipboard failure',
        delay: 'Hold clipboard response until unchecked',
        writes: 'Clipboard requests',
        clipboard: 'Demo clipboard',
        description:
            'Success and info stay visible for 5 seconds, warnings and errors for 10. Hover to pause. Dismiss Logger errors and messages with a failed copy manually.',
        owner: 'Switch owner',
        dialog: 'Open dialog',
        title: 'Notification in a dialog',
        hint: 'Add a message and use Tab and Shift+Tab to reach both sets of actions. Escape closes only the dialog.',
        mode: 'Message type',
        publish: 'Show'
    }
};
