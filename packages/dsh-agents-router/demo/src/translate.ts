import { locales } from '../../src/shared/constants/localizations/RouterUiLocalization.ts';

const dictionary: Readonly<Record<string, string>> = locales.ru;
export const translate = (key: string) => dictionary[key] ?? key;
