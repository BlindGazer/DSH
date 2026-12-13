import { RouterView } from '../../src/client/app/RouterView.tsx';
import { locales } from '../../src/shared/constants/localizations/RouterUiLocalization.ts';

const dictionary: Readonly<Record<string, string>> = locales.ru;

export function RouterDemo() {
    return <RouterView sessionId="demo" locale="ru" t={key => dictionary[key] ?? key} />;
}
