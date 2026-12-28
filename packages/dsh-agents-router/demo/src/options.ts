export const modes = [
    { value: 'router', ru: 'Маршрутизатор', en: 'Router' },
    { value: 'config', ru: 'Настройки плагина', en: 'Configuration' },
    { value: 'action', ru: 'Действия плагина', en: 'Plugin actions' },
    { value: 'entries', ru: 'Настройки: 3 входа', en: 'Settings: 3 entries' },
    { value: 'core', ru: 'Эталон Core', en: 'Core reference' },
    { value: 'combined', ru: 'Core + Router', en: 'Core + Router' }
] as const;
export const examples = [
    { value: 'filled', ru: 'Заполнено', en: 'Sample data' },
    { value: 'long', ru: 'Длинные пути', en: 'Long paths' },
    { value: 'empty', ru: 'Нет данных', en: 'No data' },
    { value: 'loading', ru: 'Загрузка', en: 'Loading' },
    { value: 'error', ru: 'Ошибка', en: 'Error' },
    { value: 'logging', ru: 'Логи включены', en: 'Logging enabled' },
    { value: 'slow-load', ru: 'Загрузка настроек: 2 с', en: 'Settings load: 2 sec' },
    { value: 'load-error', ru: 'Ошибка загрузки настроек', en: 'Settings load error' },
    { value: 'save-error', ru: 'Ошибка сохранения', en: 'Save failure' },
    { value: 'incomplete', ru: 'Неполный ответ', en: 'Incomplete response' },
    { value: 'saving', ru: 'Медленная запись', en: 'Slow save' }
] as const;

export const params = new URLSearchParams(location.search);
export const mode = modes.find(item => item.value === params.get('mode'))?.value ?? 'router';
export const example = examples.find(item => item.value === params.get('example'))?.value ?? 'filled';

// Новый документ сбрасывает данные и убирает таблицы стилей, добавленные Vite.
export function navigate(key: 'mode' | 'example', value: string) {
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.set(key, value);
    location.assign(url);
}

export function replaceOption(key: 'theme' | 'lang' | 'width', value: string) {
    const url = new URL(location.href);
    url.searchParams.set(key, value);
    history.replaceState(null, '', url);
}

export function applyTheme(dark: boolean) {
    const theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.body.toggleAttribute('data-ds-dark-theme', dark);
    replaceOption('theme', theme);
}
