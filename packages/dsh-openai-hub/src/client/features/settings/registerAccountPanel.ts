import { PackageId } from '../../../shared/constants/runtime.ts';
import type { OpenAIHubRemote } from '../../../shared/remote.ts';
import { CodexModelsFooterEntry } from './CodexModelsFooterEntry.tsx';
import { type CodexSlotContext, type OpenAICodexController, registerCodexSlot } from './openAICodexRuntime.ts';

export const namespace = 'settings.openai-hub';

export function registerAccountPanels(
    context: CodexSlotContext,
    controller: OpenAICodexController,
    remote: OpenAIHubRemote,
    label: () => string
) {
    for (const slot of [
        { name: 'plugins.bundle.config', key: PackageId, locale: namespace },
        { name: 'settings.models.footer', id: 'openai-hub-models', order: 60, label, locale: namespace }
    ]) {
        registerCodexSlot(
            context,
            slot,
            CodexModelsFooterEntry,
            { controller, models: slot.name === 'settings.models.footer' },
            error => remote.reportUiError(error),
            componentId => remote.reportUiReady(componentId)
        );
    }
}
