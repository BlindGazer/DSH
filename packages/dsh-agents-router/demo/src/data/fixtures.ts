import type {
    DiscoveredRuleWithState,
    GlobalSettings,
    ProjectSettings,
    RouterStateResponse
} from '../../../src/shared/models/RouterModels.ts';

import { example } from '../options.ts';

const long = example === 'long';
const projectRoot = long ? `/demo/atlas/${'workspaces/design-system/packages/'.repeat(4)}web-client` : '/demo/atlas';
const skillPath = 'agents/front/skills/check-focus/SKILL.md';
export const initialPath = long ? `src/ui/${'accessibility/navigation/'.repeat(5)}Dialog.tsx` : 'src/ui/Dialog.tsx';
export const initialAudit = example === 'empty' ? '' : `10:15:00 workset.add ${initialPath}\n10:15:01 rules.active agents.md, keyboard.md`;

export function rulesFor(paths: readonly string[]): DiscoveredRuleWithState[] {
    function rule(area: string, source: string, description: string, characters: number, appliesTo: string[]): DiscoveredRuleWithState {
        const always = appliesTo.includes('always');
        const selected = always || paths.some(path => appliesTo.includes(path));
        return {
            area,
            source,
            sourcePath: source,
            filePath: `${projectRoot}/${source}`,
            description,
            characters,
            appliesTo,
            enabled: true,
            selected,
            reason: always ? 'Всегда' : selected ? 'Путь совпадает' : 'Путь не совпадает'
        };
    }
    if (example === 'empty') return [];
    return [
        rule('common', 'agents/agents.md', 'Проверяйте изменения перед отправкой.', 2400, ['always']),
        rule(
            'front',
            long ? `agents/front/rules/${'keyboard-navigation/'.repeat(5)}keyboard.md` : 'agents/front/rules/keyboard.md',
            'После закрытия диалога верните фокус на кнопку открытия.',
            1600,
            [initialPath, 'src/ui/Dialog.module.scss']
        ),
        rule('server', 'agents/server/rules/storage.md', 'Сохраняйте записи в одной транзакции.', 1200, ['src/server/store.ts'])
    ];
}

export function demoState(
    sessionId: string,
    activePaths: string[],
    settings: ProjectSettings,
    globalSettings: GlobalSettings
): RouterStateResponse {
    const base = {
        sessionId,
        projectRoot,
        workspaceRoot: projectRoot,
        resolverMode: settings.resolverMode,
        instructionsRoot: settings.instructionsRoot,
        resolvedInstructionsRoot:
            settings.resolverMode === 'absolute' ? settings.instructionsRoot : `${projectRoot}/${settings.instructionsRoot}`,
        status: 'idle' as const,
        canReset: true,
        activePaths,
        settings,
        globalSettings
    };
    const metrics = { tokenBudget: settings.tokenBudget, lastUpdated: Date.UTC(2026, 0, 12, 10, 15, 1) };
    if (example === 'empty') {
        return { ...base, rules: [], areas: [], skills: [], diagnostics: [], coverage: [], metrics: { ...metrics, estimatedTokens: 0 } };
    }
    const rules = rulesFor(activePaths);
    const active = rules.filter(rule => rule.selected);
    const characters = active.reduce((sum, rule) => sum + (rule.characters ?? 0), 0);
    const areaCatalog = { count: 2, characters: 480 };
    const skillCatalog = { count: 1, characters: 320 };
    const loadedSkills = { count: 1, names: ['check-focus'], characters: 1200, scope: 'session' };
    const total = characters + areaCatalog.characters + skillCatalog.characters + loadedSkills.characters;
    return {
        ...base,
        rules,
        metrics: {
            ...metrics,
            estimatedTokens: Math.ceil(total / 4),
            rules: { count: active.length, characters },
            areaCatalog,
            skillCatalog,
            loadedSkills,
            uniqueCurrentSetCharacters: total,
            visibleKnownPluginCharacters: 7200
        },
        areas: [
            { name: 'front', path: ['src/ui/'], reason: 'Интерфейс' },
            { name: 'server', path: ['src/server/'], reason: 'Сервер' }
        ],
        skills: [
            {
                area: 'front',
                name: 'check-focus',
                sourcePath: skillPath,
                filePath: `${projectRoot}/${skillPath}`,
                enabled: true,
                description: 'Проверка фокуса при навигации с клавиатуры.',
                invocation: { userInvocable: true, modelInvocable: true }
            }
        ],
        diagnostics: [{ key: 'legacy', code: 'missing-area', path: 'src/legacy/', message: 'Каталог области не найден.' }],
        coverage: [
            { tool: 'read', pathField: 'file_path', coverage: 'Один файл' },
            { tool: 'glob / grep', pathField: 'none', coverage: 'Поиск без изменения рабочего набора' }
        ]
    };
}
