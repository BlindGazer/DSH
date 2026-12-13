export const modes = [
    { value: 'router', label: 'Router' },
    { value: 'core', label: 'Эталон Core' },
    { value: 'combined', label: 'Core + Router' },
    { value: 'config', label: 'Настройки плагина' },
    { value: 'action', label: 'Действия плагина' }
] as const;
export const examples = [
    { value: 'filled', label: 'Заполнено' },
    { value: 'long', label: 'Длинные пути' },
    { value: 'empty', label: 'Нет данных' },
    { value: 'loading', label: 'Загрузка' },
    { value: 'error', label: 'Ошибка' }
] as const;

const params = new URLSearchParams(location.search);
export const mode = modes.find(item => item.value === params.get('mode'))?.value ?? 'router';
export const example = examples.find(item => item.value === params.get('example'))?.value ?? 'filled';

// Новый документ сбрасывает данные и убирает таблицы стилей, добавленные Vite.
export function navigate(key: 'mode' | 'example', value: string) {
    const url = new URL(location.href);
    url.searchParams.set(key, value);
    location.assign(url);
}

export function applyTheme(dark: boolean) {
    const theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.body.toggleAttribute('data-ds-dark-theme', dark);
    const url = new URL(location.href);
    url.searchParams.set('theme', theme);
    history.replaceState(null, '', url);
}
