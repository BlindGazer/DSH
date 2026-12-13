import type { DshTranslate } from '@kalex/dsh-core';
import { locales } from '../../src/shared/constants/localizations/RouterUiLocalization.ts';

const dictionary: Readonly<Record<string, string>> = locales.ru;
export const translate: DshTranslate = (key, params) =>
    (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (token, name: string) => String(params?.[name] ?? token));
