import { useEffectiveTheme } from '@kalex/dsh-core';
import { useState } from 'react';
import { OpenAICodexController } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { translateOpenAICodex } from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { demoRemote } from './demoRemote.ts';
import { demoText } from './shared/constants/localizations/demo.ts';

export function useHubDemo() {
    const theme = useEffectiveTheme();
    const [locale, setLocale] = useState<'ru' | 'en'>('ru');
    const [width, setWidth] = useState(760);
    const [controller, setController] = useState(() => new OpenAICodexController(demoRemote()));
    return {
        controller,
        locale,
        theme,
        width,
        setWidth,
        text: translateOpenAICodex.bind(undefined, locale),
        labels: demoText[locale],
        toggleLocale: () => setLocale(locale === 'ru' ? 'en' : 'ru'),
        toggleTheme: () => document.documentElement.setAttribute('data-theme', theme === 'light' ? 'dark' : 'light'),
        reset: () => setController(new OpenAICodexController(demoRemote()))
    };
}
