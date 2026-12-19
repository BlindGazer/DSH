import type { LocaleId } from '@deepseek-ai/dsh-client-locale';
import type { FunctionComponent } from 'react';
import type { DshClientContext, DshSlotRegistrationOptions, DshSlotsService, DshThemeProps } from './DshContext.ts';

export interface DshLocaleService {
    getLocale(): DshLocaleSnapshot;
    getSnapshot(): DshLocaleSnapshot;
    subscribe(listener: () => void): () => void;
}

export type DshActiveLocale = LocaleId;

// В RC1 импорт locale/client требует пакеты оболочки из devDependencies, поэтому Core описывает только используемые методы.
export type DshTranslate<Key extends string = string> = (key: Key, params?: Readonly<Record<string, string | number>>) => string;

export interface DshLocaleSnapshot {
    readonly active: DshActiveLocale;
    readonly revision: number;
}

export interface DshLocalizationService extends DshLocaleService {
    register(namespace: string, locale: DshActiveLocale, dictionary: Readonly<Record<string, string>>): () => void;
    bind(namespace: string): DshTranslate;
}

export interface DshLocalizedSlotRegistrationOptions extends DshSlotRegistrationOptions {
    readonly locale: string;
}

export interface DshLocalizedSlotProps {
    readonly t: DshTranslate;
}

export interface DshLocalizedSlotsService extends DshSlotsService {
    register<Props extends object = Record<never, never>>(
        options: DshLocalizedSlotRegistrationOptions,
        component: FunctionComponent<Props & DshLocalizedSlotProps & DshThemeProps>
    ): () => void;
    register<Props extends object = Record<never, never>>(
        options: DshSlotRegistrationOptions,
        component: FunctionComponent<Props>
    ): () => void;
}

export interface DshLocalizedClientContext extends DshClientContext {
    readonly locale: DshLocalizationService;
    readonly slots: DshLocalizedSlotsService;
}
