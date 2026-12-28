import type { DshLocaleCode } from '@kalex/dsh-core';
import { useEffect, useState } from 'react';
import { params, replaceOption } from './options.ts';

export function useDemoOptions() {
    const [locale, setLocale] = useState<DshLocaleCode>(params.get('lang') === 'en' ? 'en' : 'ru');
    const [narrow, setNarrow] = useState(params.get('width') === '360');
    const toggleLocale = () => {
        const next = locale === 'ru' ? 'en' : 'ru';
        setLocale(next);
        replaceOption('lang', next);
    };
    const toggleWidth = () => {
        setNarrow(!narrow);
        replaceOption('width', narrow ? '770' : '360');
    };
    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);
    return { locale, narrow, toggleLocale, toggleWidth };
}
