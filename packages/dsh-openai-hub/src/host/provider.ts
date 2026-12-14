import type { Model, Provider } from '@earendil-works/pi-ai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { OPENAI_CODEX_MODELS } from '@earendil-works/pi-ai/providers/openai-codex.models';
import type { ModelChoice } from '../shared/accounts.ts';
import { ProviderRoute } from '../shared/constants/runtime.ts';

import { hubFetch, withHubNetwork } from './network.ts';

export type CodexModel = Model<'openai-codex-responses'>;
export const DEFAULT_CODEX_REASONING_LEVEL = 'medium';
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
            const clean = { ...options, transport: 'sse' as const, fetch: hubFetch };
            delete clean.temperature;
            return withHubNetwork(() => provider.stream<'openai-codex-responses'>(model, context, clean));
        },
        streamSimple(model, context, options) {
            const clean = { ...options, transport: 'sse' as const, fetch: hubFetch };
            delete clean.temperature;
            return withHubNetwork(() => provider.streamSimple(model, context, clean));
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
