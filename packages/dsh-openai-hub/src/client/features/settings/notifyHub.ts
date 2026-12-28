import { type NotificationInput, publishNotification } from '@kalex/dsh-core';
import { type OpenAICodexText, translateOpenAICodex } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';

// В общей очереди остаются только переводы и публичное имя сохраненной записи, не снимок и не ответ сервера.
export function notifyHub(severity: NotificationInput['severity'], title: OpenAICodexText, message: OpenAICodexText, name?: string) {
    publishNotification({
        source: 'OpenAI Hub',
        severity,
        title: locale => `${name ? `${name}: ` : ''}${translateOpenAICodex(locale, title)}`,
        message: locale => translateOpenAICodex(locale, message)
    });
}
