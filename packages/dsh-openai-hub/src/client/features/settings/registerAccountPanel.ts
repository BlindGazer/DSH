import { PackageId } from '../../../shared/constants/runtime.ts';
import type { OpenAIHubRemote } from '../../../shared/remote.ts';
import { CodexModelsFooterEntry } from './CodexModelsFooterEntry.tsx';
import { type CodexSlotContext, type OpenAICodexController, registerCodexSlot } from './openAICodexRuntime.ts';

export const namespace = 'settings.openai-hub';

export function registerAccountPanel(
    context: CodexSlotContext,
    controller: OpenAICodexController,
    remote: OpenAIHubRemote,
    surface: 'page' | 'models',
    label: () => string
) {
    const slot =
        surface === 'page'
            ? { name: 'plugins.bundle.config', id: 'openai-hub-settings', key: PackageId }
            : { name: 'settings.models.footer', id: 'openai-hub-models', order: 60, label };
    registerCodexSlot(
        context,
        { ...slot, locale: namespace },
        CodexModelsFooterEntry,
        { controller },
        error => remote.reportUiError(error),
        componentId => remote.reportUiReady(componentId)
    );
}
