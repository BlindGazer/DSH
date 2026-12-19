import type { FunctionComponent } from 'react';
import type { DshLocaleService } from './DshLocalization.ts';

/**
 * Языки локальных словарей Core, а не полный набор доступных локалей DSH.
 */
export type DshLocaleCode = 'en' | 'ru';

/**
 * Настройка выбора языка (автоматически от хоста DSH или фиксированный код).
 */
export type DshLocalePreference = 'auto' | DshLocaleCode;

/**
 * Базовые цветовые режимы темы интерфейса.
 */
export type DshThemeMode = 'dark' | 'light';

/**
 * Идентификатор темы (встроенные 'dark' | 'light' или имя зарегистрированной пользовательской темы).
 */
export type DshThemeId = DshThemeMode | string;

/**
 * Настройка темы (автоматическое определение темы DSH или явный идентификатор темы).
 */
export type DshThemePreference = 'auto' | DshThemeId;

export interface DshThemeProps {
    useTheme<Selected>(selector: (snapshot: { readonly active: { readonly colorScheme: DshThemeMode } }) => Selected): Selected;
}

export interface DshResponsiveProps {
    useMobile(): boolean;
    useMediaQuery(query: string): boolean;
}

/**
 * Параметры регистрации UI-компонента в слоте оболочки DSH.
 */
export interface DshSlotRegistrationOptions {
    readonly name: string;
    readonly id?: string;
    readonly key?: string;
    readonly order?: number;
    readonly label?: string | (() => string);
    readonly inject?: (...args: never[]) => object;
}

/**
 * Контракт сервиса слотов клиентского интерфейса DSH.
 */
export interface DshSlotsService {
    inject(slotName: string, callback: () => () => void): () => void;
    register<Props extends object = Record<never, never>>(
        options: DshSlotRegistrationOptions,
        component: FunctionComponent<Props>
    ): () => void;
}

export type { DshLocaleService } from './DshLocalization.ts';

/**
 * Контекст клиентского плагина DSH, передаваемый в функцию apply(ctx).
 */
export interface DshClientContext {
    readonly slots: DshSlotsService;
    readonly locale?: DshLocaleService;
}
