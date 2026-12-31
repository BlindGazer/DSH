import { DEFAULT_PROJECT_SETTINGS } from '../../../../shared/constants/constants.ts';
import type { ProjectSettings } from '../../../../shared/models/RouterModels.ts';
import { validateProjectSettings } from '../../../../shared/utils/validation.ts';
import { InvalidRouterResponse } from '../../../app/routerLogger.ts';

export interface ProjectSettingsReply {
    readonly ok?: boolean;
    readonly settings?: object | null;
}

const fields = Object.keys(DEFAULT_PROJECT_SETTINGS) as (keyof ProjectSettings)[];
const categories = Object.keys(DEFAULT_PROJECT_SETTINGS.logCategories) as (keyof ProjectSettings['logCategories'])[];

export interface ProjectEdits {
    readonly fields: ReadonlySet<Exclude<keyof ProjectSettings, 'logCategories'>>;
    readonly categories: ReadonlySet<keyof ProjectSettings['logCategories']>;
}

export function projectEdits(base: ProjectSettings, draft: ProjectSettings, pending?: ProjectEdits): ProjectEdits {
    const changed = new Set(pending?.fields);
    const flags = new Set(pending?.categories);
    for (const key of fields) {
        if (key === 'logCategories') continue;
        const before = base[key];
        const value = draft[key];
        if (value === before) continue;
        if (Array.isArray(value) && Array.isArray(before) && value.length === before.length && value.every((name, i) => name === before[i]))
            continue;
        changed.add(key);
    }
    for (const key of categories) {
        if (draft.logCategories[key] !== base.logCategories[key]) flags.add(key);
    }
    return { fields: changed, categories: flags };
}

// При чтении сравниваем с предыдущим снимком, при подтверждении записи с отправленным черновиком.
export function applyProjectEdits(
    base: ProjectSettings,
    draft: ProjectSettings,
    incoming: ProjectSettings,
    pending?: ProjectEdits
): ProjectSettings {
    if (base === draft && !pending) return incoming;
    const edits = projectEdits(base, draft, pending);
    if (!edits.fields.size && !edits.categories.size) return incoming;
    const merged = { ...incoming, logCategories: { ...incoming.logCategories } };
    for (const key of edits.fields) Object.assign(merged, { [key]: draft[key] });
    for (const key of edits.categories) merged.logCategories[key] = draft.logCategories[key];
    return merged;
}

export function confirmedProjectSettings(reply: ProjectSettingsReply | null): ProjectSettings {
    const value = reply?.settings;
    // Валидатор файлов подставляет пропущенные значения. При чтении и записи ответ обязан быть полным.
    const complete = value && fields.every(key => Object.hasOwn(value, key));
    const result = complete ? validateProjectSettings(value) : undefined;
    if (!result?.valid || (reply?.ok !== undefined && reply.ok !== true))
        throw new InvalidRouterResponse('Invalid project settings response');
    return result.settings;
}
