import { publishNotification } from '@kalex/dsh-core';
import { proxyDictionaries } from '../../shared/constants/localizations/ProxyLocalization.ts';

export function notifyProxy(key: string, severity: 'success' | 'warning' | 'error' = 'success', count?: number) {
    publishNotification({
        source: 'Proxy Provider',
        severity,
        message: locale => {
            const dictionary: Readonly<Record<string, string>> = proxyDictionaries[locale];
            const singular = count === 1 ? dictionary[`${key}One`] : undefined;
            const text = singular ?? dictionary[key] ?? dictionary.Error ?? '';
            return count === undefined ? text : text.replace('{count}', new Intl.NumberFormat(locale).format(count));
        }
    });
}
