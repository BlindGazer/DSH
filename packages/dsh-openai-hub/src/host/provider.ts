import type { Model, Provider, StreamOptions } from '@earendil-works/pi-ai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { OPENAI_CODEX_MODELS } from '@earendil-works/pi-ai/providers/openai-codex.models';
import type { ModelChoice } from '../shared/accounts.ts';
import { ProviderRoute } from '../shared/constants/runtime.ts';

import { hubFetch, observeStreamErrors, withHubNetwork } from './network.ts';

export type CodexModel = Model<'openai-codex-responses'>;
export const DEFAULT_CODEX_REASONING_LEVEL = 'medium';

function codexOptions<T extends StreamOptions>(options?: T) {
    const clean = {
        ...options,
        transport: 'sse' as const,
        fetch: hubFetch,
        onProviderStreamEvent: observeStreamErrors(options?.onProviderStreamEvent)
    };
    delete clean.temperature;
    return clean;
}

export function createCodexProvider(models?: readonly CodexModel[], settings?: readonly ModelChoice[]): Provider<'openai-codex-responses'> {
    const provider = openaiCodexProvider();
    // Каталог фиксируем при сборке Hub: в Desktop RC1 он старше, чем в Web.
    const catalog = models ?? Object.values(OPENAI_CODEX_MODELS);
    return {
        ...provider,
        id: ProviderRoute,
        name: 'OpenAI Hub',
        auth: {
            ...provider.auth,
            apiKey: {
                name: 'OpenAI Hub',
                async resolve({ credential }) {
                    return credential?.type === 'api_key' && credential.key
                        ? { auth: { apiKey: credential.key }, source: 'OpenAI Hub' }
                        : undefined;
                }
            }
        },
        stream(model, context, options) {
            return withHubNetwork(() => provider.stream<'openai-codex-responses'>(model, context, codexOptions(options)));
        },
        streamSimple(model, context, options) {
            return withHubNetwork(() => provider.streamSimple(model, context, codexOptions(options)));
        },
        getModels() {
            if (!settings) return catalog.map(model => ({ ...model, provider: ProviderRoute }));
            return settings.flatMap(preference => {
                const model = catalog.find(item => item.id === preference.id);
                return model && preference.enabled ? [{ ...model, provider: ProviderRoute, name: preference.name }] : [];
            });
        }
    };
}
