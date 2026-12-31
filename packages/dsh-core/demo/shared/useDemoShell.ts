import { type DshLocaleCode, type DshThemeMode, useEffectiveTheme } from '@kalex/dsh-core';
import { useState } from 'react';
import { shellLabels } from './constants/localizations/shell.ts';

export function useDemoShell() {
    const [locale, setLocale] = useState<DshLocaleCode>('ru');
    const [theme, setTheme] = useState<DshThemeMode>('dark');
    const [width, setWidth] = useState(770);
    return {
        locale,
        theme,
        themeId: useEffectiveTheme(theme),
        labels: shellLabels[locale],
        width,
        setWidth,
        toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
        toggleLocale: () => setLocale(locale === 'ru' ? 'en' : 'ru')
    };
}
