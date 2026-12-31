import type { DshLocaleCode, DshLocalizedSlotProps, DshSlotRegistrationOptions, DshThemeProps } from '@kalex/dsh-core';
import type { FunctionComponent } from 'react';
import type { CodexSlotContext, OpenAICodexController } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { registerAccountPanel } from '../../src/client/features/settings/registerAccountPanel.ts';
import { translateOpenAICodex } from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { PackageId } from '../../src/shared/constants/runtime.ts';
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

// В демо обе поверхности используют регистрацию Hub и один контроллер. Слот страницы активируем здесь, а не в apply.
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
    for (const surface of ['models', 'page'] as const) registerAccountPanel({ slots, locale }, controller, remote, surface, label);
    return (page: boolean) => {
        const panel = [...panels].find(slot =>
            page
                ? slot.name === 'plugins.bundle.config' && slot.key === PackageId
                : slot.name === 'settings.models.footer' && slot.id === 'openai-hub-models'
        );
        if (!panel) throw new Error('Missing Hub account panel');
        return panel;
    };
}
