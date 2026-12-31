import type { DshLocaleCode, DshLocalizedSlotProps, DshSlotRegistrationOptions, DshThemeProps } from '@kalex/dsh-core';
import type { FunctionComponent } from 'react';
import type { CodexSlotContext, OpenAICodexController } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { registerAccountPanels } from '../../src/client/features/settings/registerAccountPanel.ts';
import { translateOpenAICodex } from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import type { OpenAIHubRemote } from '../../src/shared/remote.ts';

interface PanelProps extends DshLocalizedSlotProps, DshThemeProps {
    readonly view?: 'page';
}
interface Panel extends DshSlotRegistrationOptions {
    readonly Component: FunctionComponent<PanelProps>;
}

export function demoLanguage() {
    const listeners = new Set<() => void>();
    let snapshot = { active: 'ru' as DshLocaleCode, revision: 0 };
    return {
        getSnapshot: () => snapshot,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        toggle() {
            snapshot = { active: snapshot.active === 'ru' ? 'en' : 'ru', revision: snapshot.revision + 1 };
            for (const listener of listeners) listener();
        }
    };
}

export function demoPanels(controller: OpenAICodexController, remote: OpenAIHubRemote, locale: ReturnType<typeof demoLanguage>) {
    const panels = new Set<Panel>();
    const slots: CodexSlotContext['slots'] = {
        inject: (_name, setup) => setup(),
        register(options, component) {
            const panel = { ...options, Component: component as FunctionComponent<PanelProps> };
            panels.add(panel);
            return () => panels.delete(panel);
        }
    };
    const label = () => translateOpenAICodex(locale.getSnapshot().active, 'title');
    registerAccountPanels({ slots, locale }, controller, remote, label);
    return (bundleKey?: string) =>
        [...panels].find(slot =>
            bundleKey !== undefined
                ? slot.name === 'plugins.bundle.config' && slot.key === bundleKey
                : slot.name === 'settings.models.footer' && slot.id === 'openai-hub-models'
        );
}
