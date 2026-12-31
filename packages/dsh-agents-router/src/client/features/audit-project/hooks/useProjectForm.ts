import { type FormEvent, useState } from 'react';
import type { ProjectSettings } from '../../../../shared/models/RouterModels.ts';
import { validateProjectSettings } from '../../../../shared/utils/validation.ts';
import { cleanNameList } from '../../../utils/name-list.ts';

type Corrections = Partial<Record<keyof ProjectSettings, string>>;

function projectInput(settings: ProjectSettings) {
    return {
        ...settings,
        rootInstructionFileNames: cleanNameList(settings.rootInstructionFileNames),
        instructionDirectoryNames: cleanNameList(settings.instructionDirectoryNames)
    };
}

// Текст получен только из локального валидатора. Не выводим ответы сервера в полях.
function corrections(errors: string[]): Corrections {
    const fields: Corrections = {};
    for (const error of errors) {
        const field = error.split(' ', 1)[0];
        switch (field) {
            case 'instructionsRoot':
                fields.instructionsRoot = error.includes('non-empty') ? 'missingProjectRoot' : 'invalidProjectRoot';
                break;
            case 'rulesFolder':
            case 'skillsFolder':
            case 'mainFile':
                if (error.startsWith('rulesFolder and skillsFolder')) fields.skillsFolder = 'distinctProjectFolders';
                else fields[field] = 'projectNameOnly';
                break;
            case 'tokenBudget':
                fields.tokenBudget = 'invalidProjectBudget';
                break;
            case 'instructionDirectoryNames':
            case 'rootInstructionFileNames':
                fields[field] = 'projectNamesOnly';
                break;
        }
    }
    return fields;
}

export function useProjectForm(settings: ProjectSettings, save: (input: ProjectSettings) => Promise<void>, busy: boolean) {
    const [checking, setChecking] = useState(false);
    const fields: Corrections = checking ? corrections(validateProjectSettings(projectInput(settings)).errors) : {};
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;
        const input = projectInput(settings);
        const result = validateProjectSettings(input);
        const first = Object.keys(corrections(result.errors))[0];
        if (first) {
            setChecking(true);
            const target = event.currentTarget.elements.namedItem(first);
            if (target instanceof HTMLElement) {
                target.focus({ preventScroll: true });
                target.scrollIntoView?.({ block: 'center' });
            }
            return;
        }
        setChecking(false);
        void save(input);
    }
    return { fields, submit };
}
