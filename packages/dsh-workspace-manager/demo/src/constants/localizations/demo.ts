const en = {
    menu: 'Workspace menu',
    page: 'Plugin page',
    settings: 'General settings',
    session: 'New session',
    edit: 'Edit workspace',
    reveal: 'Show in folder',
    archive: 'Archive all sessions',
    delete: 'Delete workspace',
    name: 'Name',
    preview: 'DSH command preview. No apps or sessions are launched.',
    confirm: 'Confirm in this demo only. No DSH data will change.',
    scenario: 'Example',
    examples: {
        normal: 'Primary repository',
        linked: 'Linked worktree',
        locked: 'Locked worktree',
        long: 'Long paths and branch',
        single: 'Primary folder only',
        conflict: 'Previous folder conflict',
        permissionsFailure: 'Permissions: first load failed',
        rejected: 'Permissions: first save rejected',
        loading: 'Slow loading',
        empty: 'No branches or worktrees',
        git: 'Git unavailable',
        retry: 'Retry opening a session',
        warning: 'Warning after deletion',
        vscode: 'VS Code unavailable',
        settingsFailure: 'Settings: first save rejected'
    }
};

const ru: typeof en = {
    menu: 'Меню пространства',
    page: 'Страница плагина',
    settings: 'Общие настройки',
    session: 'Новая сессия',
    edit: 'Изменить рабочее пространство',
    reveal: 'Показать в папке',
    archive: 'Архивировать все сессии',
    delete: 'Удалить рабочее пространство',
    name: 'Название',
    preview: 'Демонстрация команды DSH. Приложения и сессии не запускаются.',
    confirm: 'Подтверждение только в демо. Данные DSH не изменятся.',
    scenario: 'Пример',
    examples: {
        normal: 'Основной репозиторий',
        linked: 'Дополнительное дерево',
        locked: 'Заблокированное дерево',
        long: 'Длинные пути и ветка',
        single: 'Только основная папка',
        conflict: 'Конфликт прежних папок',
        permissionsFailure: 'Права: ошибка при первой загрузке',
        rejected: 'Права: отказ при первой записи',
        loading: 'Медленная загрузка',
        empty: 'Нет веток и деревьев',
        git: 'Git недоступен',
        retry: 'Повтор открытия сессии',
        warning: 'Предупреждение при удалении',
        vscode: 'VS Code недоступен',
        settingsFailure: 'Настройки: отказ при первой записи'
    }
};

export const demoLabels = { en, ru };
export type Scenario = keyof typeof en.examples;
export type Tab = 'menu' | 'page' | 'settings';
export type NativeCommand = 'edit' | 'archive' | 'delete' | 'session' | 'reveal';
