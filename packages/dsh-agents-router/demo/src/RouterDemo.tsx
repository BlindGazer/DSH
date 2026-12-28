import type { DshLocaleCode } from '@kalex/dsh-core';
import { RouterView } from '../../src/client/app/RouterView.tsx';
import { translate } from './translate.ts';

export function RouterDemo({ locale = 'ru' }: { locale?: DshLocaleCode }) {
    return <RouterView sessionId="demo" locale={locale} t={translate(locale)} />;
}
