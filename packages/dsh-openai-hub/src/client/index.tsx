import { openAICodexLocaleDictionaries } from '../shared/constants/localizations/OpenAICodexLocalization.ts';
import { TYPERT_REMOTE } from '../shared/remote.ts';
import { CodexModelsFooterEntry } from './features/settings/CodexModelsFooterEntry.tsx';
import { CodexQuotaDock } from './features/settings/CodexQuotaDock.tsx';
import { CodexUsageNotification } from './features/settings/CodexUsageNotification.tsx';
import type { OpenAICodexClientContext } from './features/settings/openAICodexRuntime.ts';
import { OpenAICodexController, registerCodexSlot } from './features/settings/openAICodexRuntime.ts';
import { disposeQuotaPolling } from './features/settings/quotaPolling.ts';
import { createOpenAIHubRemote } from './features/settings/remoteBoundary.ts';

export const name = '@kalex/dsh-openai-hub';
export const inject: readonly string[] = ['slots', 'locale', 'theme', 'remote', 'modelDirectories'];
export async function apply(context: OpenAICodexClientContext): Promise<() => Promise<void>> {
    const disposeRemote = await context.remote.$mount(TYPERT_REMOTE);
    try {
        const controller = registerSettings(context);
        return async () => {
            disposeQuotaPolling(controller);
            await disposeRemote();
        };
    } catch (error) {
        await disposeRemote();
        throw error;
    }
}

function registerSettings(context: OpenAICodexClientContext): OpenAICodexController {
    const wire = context.get('remote:openaiHub');
    if (!wire) throw new Error('OpenAI Hub Remote service did not mount');
    const remote = createOpenAIHubRemote(wire);
    const namespace = 'settings.openai-hub';
    for (const [language, dictionary] of Object.entries(openAICodexLocaleDictionaries)) {
        context.effect(() => context.locale.register(namespace, language, dictionary), `openai-hub: locale ${language}`);
    }
    const label = context.locale.bind(namespace);
    const controller = new OpenAICodexController(remote);
    registerCodexSlot(
        context,
        { name: 'settings.models.footer', id: 'openai-hub-models', order: 60, locale: namespace, label: () => label('title') },
        CodexModelsFooterEntry,
        { controller },
        error => remote.reportUiError(error),
        componentId => remote.reportUiReady(componentId)
    );
    registerCodexSlot(
        context,
        { name: 'conversation.composer.dock', id: 'openai-hub-quota', order: 2, locale: namespace },
        CodexQuotaDock,
        { controller, directories: context.modelDirectories },
        error => remote.reportUiError(error),
        componentId => remote.reportUiReady(componentId)
    );
    registerCodexSlot(
        context,
        { name: 'shell.overlay', id: 'openai-hub-usage-error', locale: namespace },
        CodexUsageNotification,
        { controller },
        error => remote.reportUiError(error),
        componentId => remote.reportUiReady(componentId)
    );
    return controller;
}
