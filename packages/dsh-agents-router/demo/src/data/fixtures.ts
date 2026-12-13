import type {
    DiscoveredRuleWithState,
    GlobalSettings,
    ProjectSettings,
    RouterStateResponse
} from '../../../src/shared/models/RouterModels.ts';

const projectRoot = '/demo/atlas';
const skillPath = 'agents/front/skills/check-focus/SKILL.md';
export const initialPath = 'src/ui/Dialog.tsx';
export const initialAudit = `10:15:00 workset.add ${initialPath}\n10:15:01 rules.active agents.md, keyboard.md`;

export function rulesFor(paths: readonly string[]): DiscoveredRuleWithState[] {
    function rule(area: string, source: string, description: string, characters: number, appliesTo: string[]): DiscoveredRuleWithState {
        const selected = !appliesTo.length || paths.some(path => appliesTo.includes(path));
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
            reason: !appliesTo.length ? 'Всегда' : selected ? 'Путь совпадает' : 'Путь не совпадает'
        };
    }
    return [
        rule('common', 'agents/agents.md', 'Проверяйте изменения перед отправкой.', 2400, []),
        rule('front', 'agents/front/rules/keyboard.md', 'После закрытия диалога верните фокус на кнопку открытия.', 1600, [
            initialPath,
            'src/ui/Dialog.module.scss'
        ]),
        rule('server', 'agents/server/rules/storage.md', 'Сохраняйте записи в одной транзакции.', 1200, ['src/server/store.ts'])
    ];
}

export function demoState(
    sessionId: string,
    activePaths: string[],
    settings: ProjectSettings,
    globalSettings: GlobalSettings
): RouterStateResponse {
    const rules = rulesFor(activePaths);
    const active = rules.filter(rule => rule.selected);
    const characters = active.reduce((sum, rule) => sum + (rule.characters ?? 0), 0);
    const areaCatalog = { count: 2, characters: 480 };
    const skillCatalog = { count: 1, characters: 320 };
    const loadedSkills = { count: 1, names: ['check-focus'], characters: 1200, scope: 'session' };
    const total = characters + areaCatalog.characters + skillCatalog.characters + loadedSkills.characters;
    return {
        sessionId,
        projectRoot,
        resolvedInstructionsRoot: `${projectRoot}/${settings.instructionsRoot}`,
        status: 'idle',
        canReset: true,
        activePaths,
        rules,
        settings,
        globalSettings,
        metrics: {
            estimatedTokens: Math.ceil(total / 4),
            tokenBudget: settings.tokenBudget,
            lastUpdated: Date.UTC(2026, 0, 12, 10, 15, 1),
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
