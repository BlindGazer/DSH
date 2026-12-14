import type { DshLogger, JsonValue } from '@kalex/dsh-logger-core';
import type { OpenAIHubLogEvent } from '../shared/logging.ts';

export type HubLogger = (event: OpenAIHubLogEvent) => Promise<boolean>;

export function createHubLogger(logger?: DshLogger): HubLogger {
    return async event => {
        if (!logger) return false;
        try {
            // Старый получатель пишет только data и не должен получить необработанный текст.
            const { message, error, responseJson, ...fields } = event;
            const data: Record<string, JsonValue> = { timestamp: new Date().toISOString() };
            for (const [key, value] of Object.entries(fields)) {
                if (value !== undefined) data[key] = value;
            }
            if (responseJson) {
                const { itemCount, ...response } = responseJson;
                data.responseJson = itemCount === undefined ? response : { ...response, itemCount };
            }
            logger.record({
                event: event.event,
                level: event.phase === 'failed' && event.failureCode !== 'ABORTED' ? 'error' : 'info',
                data,
                ...(message !== undefined ? { diagnostic: { message, error } } : {})
            });
            return true;
        } catch {
            // Не подменяем ошибку провайдера сбоем необязательного получателя.
            return false;
        }
    };
}
