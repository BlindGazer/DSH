import type { DshLocaleCode, DshTranslate } from '@kalex/dsh-core';
import { locales } from '../../src/shared/constants/localizations/RouterUiLocalization.ts';

export function translate(locale: DshLocaleCode): DshTranslate {
    const dictionary: Readonly<Record<string, string>> = locales[locale];
    return (key, params) => (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (token, name: string) => String(params?.[name] ?? token));
}

export const demoLabels = {
    ru: {
        plugins: 'Плагины',
        installed: 'Установленные',
        overview: 'Описание',
        settings: 'Настройки',
        hideForm: 'Скрыть форму',
        showForm: 'Показать форму',
        toRouter: 'К панели Router',
        leaveRouter: 'Выйти из Router',
        filePreview: 'Открытие файла в демо',
        filePreviewHint: 'Это пример пути. Демо не открывает файл на диске.',
        components: 'Компоненты',
        enabled: 'Включён',
        light: 'Светлая тема',
        dark: 'Темная тема',
        wide: 'Обычная ширина',
        reset: 'Сбросить пример',
        workspace: 'Рабочая область',
        project: 'Проект',
        history: 'История',
        dialog: 'Диалог Core',
        done: 'Готово',
        showHistory: 'Показывать историю',
        projectName: 'Название проекта',
        opened: 'открыт проект',
        disabled: 'История отключена'
    },
    en: {
        plugins: 'Plugins',
        installed: 'Installed',
        overview: 'Overview',
        settings: 'Settings',
        hideForm: 'Hide form',
        showForm: 'Show form',
        toRouter: 'Go to Router',
        leaveRouter: 'Leave Router',
        filePreview: 'Open file in demo',
        filePreviewHint: 'This is a sample path. The demo does not open a file on disk.',
        components: 'Components',
        enabled: 'Enabled',
        light: 'Light theme',
        dark: 'Dark theme',
        wide: 'Full width',
        reset: 'Reset example',
        workspace: 'Workspace',
        project: 'Project',
        history: 'History',
        dialog: 'Core dialog',
        done: 'Done',
        showHistory: 'Show history',
        projectName: 'Project name',
        opened: 'opened project',
        disabled: 'History disabled'
    }
};
