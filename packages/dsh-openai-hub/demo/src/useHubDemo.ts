import { useEffectiveTheme } from '@kalex/dsh-core';
import { useState } from 'react';
import { OpenAICodexController } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { translateOpenAICodex } from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { demoRemote } from './demoRemote.ts';
import { measurePanel } from './measurePanel.ts';
import { demoText } from './shared/constants/localizations/demo.ts';

export function useHubDemo() {
    const theme = useEffectiveTheme();
    const [results, setResults] = useState<string[]>([]);
    const [locale, setLocale] = useState<'ru' | 'en'>('ru');
    const [width, setWidth] = useState(540);
    const [twoLimits, setTwoLimits] = useState(false);
    const [controller, setController] = useState(() => new OpenAICodexController(demoRemote()));
    const reset = (next: boolean) => {
        setResults([]);
        setTwoLimits(next);
        setController(new OpenAICodexController(demoRemote(next)));
    };
    return {
        controller,
        locale,
        theme,
        width,
        results,
        measure: () => setResults(measurePanel()),
        setWidth: (next: number) => {
            setResults([]);
            setWidth(next);
        },
        text: translateOpenAICodex.bind(undefined, locale),
        labels: demoText[locale],
        toggleLocale: () => {
            setResults([]);
            setLocale(locale === 'ru' ? 'en' : 'ru');
        },
        toggleTheme: () => document.documentElement.setAttribute('data-theme', theme === 'light' ? 'dark' : 'light'),
        twoLimits,
        toggleLimits: () => reset(!twoLimits),
        reset: () => reset(twoLimits)
    };
}
