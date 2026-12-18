import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PROJECT_SETTINGS, type ProjectSettings, parseAreasConfig } from '../../shared/index.ts';
import type { AreaDefinition, DiscoveredRule, DiscoveredSkill, RouterDiagnostic } from '../../shared/models/RouterModels.ts';
import {
    addRuleFile,
    areaOrder,
    collectCommandSkills,
    collectRules,
    collectSkills,
    collectTopLevelRules,
    compare,
    diagnostic,
    discoverAreaFolders,
    findCaseInsensitiveEntry,
    inside,
    posixRelative,
    type RuleDiscoveryOptions,
    type SkillDiscoveryOptions,
    safeDirectory
} from './discoveryFs.ts';
import { parseInstruction } from './frontmatter.ts';
import { matchInstructionRedirect } from './instructionRedirection.ts';

interface ProjectDiscoverySnapshot {
    projectRoot?: string;
    instructionsRoot?: string;
    rules: DiscoveredRule[];
    skills: DiscoveredSkill[];
    primarySkills: Set<DiscoveredSkill>;
    areas: Map<string, AreaDefinition>;
    areasConfigValid: boolean;
    diagnostics: RouterDiagnostic[];
    complete: boolean;
    rulesComplete: boolean;
}

interface SkillLocator {
    name?: string;
    sourcePath?: string;
    primary?: boolean;
}

/** Discover configured project instructions without creating or modifying project files. */
export async function discoverProject(
    projectPath: string,
    settings: ProjectSettings = DEFAULT_PROJECT_SETTINGS
): Promise<ProjectDiscoverySnapshot> {
    const diagnostics: RouterDiagnostic[] = [];
    const snapshot: ProjectDiscoverySnapshot = {
        rules: [],
        skills: [],
        primarySkills: new Set(),
        areas: new Map(),
        areasConfigValid: false,
        diagnostics,
        complete: true,
        rulesComplete: true
    };
    let projectRoot: string;
    try {
        projectRoot = await realpath(projectPath);
        if (!(await stat(projectRoot)).isDirectory()) throw new Error('project root is not a directory');
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorCode = (error as NodeJS.ErrnoException).code;
        diagnostics.push(diagnostic('project-root', projectPath, `cannot open project root: ${errorMessage}`));
        snapshot.complete = !['EACCES', 'EPERM', 'EIO'].includes(errorCode ?? '');
        snapshot.rulesComplete = snapshot.complete;
        return snapshot;
    }
    snapshot.projectRoot = projectRoot;
    const mode = settings.discoveryMode ?? 'merge';
    const rootLexical = path.resolve(projectRoot, ...settings.instructionsRoot.split('/'));
    const configuredInstructionsRoot = await safeDirectory(rootLexical, projectRoot, diagnostics, 'instructions-root', mode !== 'strict');
    let instructionsRoot = configuredInstructionsRoot;
    if (!instructionsRoot && mode !== 'strict' && settings.instructionsRoot === DEFAULT_PROJECT_SETTINGS.instructionsRoot) {
        instructionsRoot = await safeDirectory(path.join(projectRoot, '.agents'), projectRoot, diagnostics, 'instructions-root', true);
    }
    if (!instructionsRoot && mode === 'strict') {
        snapshot.rulesComplete = !diagnostics.some(({ message }) => /EACCES|EPERM|EIO|EMFILE|ENFILE/.test(message));
        snapshot.complete = snapshot.rulesComplete;
        return snapshot;
    }

    const excluded = (relative: string) => snapshot.areasConfigValid && matchInstructionRedirect([relative], settings) !== undefined;
    const ruleOptions: RuleDiscoveryOptions = { seenFiles: new Set<string>(), excluded };
    let excludedRoot = false;
    const skillOptions = { seenFiles: new Set<string>(), excluded };
    if (instructionsRoot) {
        snapshot.instructionsRoot = instructionsRoot;
        const configDirectory = path.join(instructionsRoot, 'dsh');
        const configFile = await findCaseInsensitiveEntry(configDirectory, 'agents-router.json', diagnostics, projectRoot);
        let configText: string | undefined;
        if (configFile) {
            try {
                const canonicalConfig = await realpath(configFile);
                if (!inside(projectRoot, canonicalConfig)) throw new Error('symbolic link points outside the project');
                configText = await readFile(canonicalConfig, 'utf8');
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                diagnostics.push(
                    diagnostic('area-config', posixRelative(projectRoot, configFile), `cannot read area config: ${errorMessage}`)
                );
            }
        }
        const parsed =
            configText === undefined
                ? { areas: new Map<string, AreaDefinition>(), errors: [], valid: true }
                : parseAreasConfig(configText, settings);
        snapshot.areasConfigValid = Boolean(configFile && configText !== undefined && parsed.valid && parsed.errors.length === 0);
        for (const message of parsed.errors)
            diagnostics.push(
                diagnostic(
                    'area-config',
                    posixRelative(projectRoot, configFile ?? path.join(configDirectory, 'agents-router.json')),
                    message
                )
            );
        // Только проверенная конфигурация может исключить собственный каталог источников.
        const selectedRoot = configuredInstructionsRoot ? settings.instructionsRoot : '.agents';
        excludedRoot = excluded(`${selectedRoot}/`) || excluded(`${posixRelative(projectRoot, instructionsRoot)}/`);
        if (!excludedRoot) {
            await discoverAreaFolders(instructionsRoot, parsed.areas, settings, projectRoot, diagnostics, excluded);
            snapshot.areas = parsed.areas;
        }
    }
    if (instructionsRoot && !excludedRoot) {
        const agentRules = { sourceVendor: 'agents' as const, ...ruleOptions };
        await addRuleFile(
            path.join(instructionsRoot, settings.mainFile),
            'global',
            projectRoot,
            snapshot.rules,
            diagnostics,
            true,
            agentRules
        );
        await collectRules(
            path.join(instructionsRoot, settings.rulesFolder),
            'global',
            projectRoot,
            snapshot.rules,
            diagnostics,
            agentRules
        );
        await collectSkills(
            path.join(instructionsRoot, settings.skillsFolder),
            'global',
            projectRoot,
            snapshot.skills,
            diagnostics,
            skillOptions
        );
        for (const [name, area] of [...snapshot.areas].toSorted(([a], [b]) => compare(a, b))) {
            if (!area.available || !area.enabled) continue;
            const directory = path.join(instructionsRoot, ...name.split('/'));
            await addRuleFile(path.join(directory, settings.mainFile), name, projectRoot, snapshot.rules, diagnostics, true, agentRules);
            await collectRules(path.join(directory, settings.rulesFolder), name, projectRoot, snapshot.rules, diagnostics, agentRules);
            await collectSkills(path.join(directory, settings.skillsFolder), name, projectRoot, snapshot.skills, diagnostics, skillOptions);
        }
    }
    // Приоритет даёт происхождение из основного каталога, а не место назначения ссылки.
    if (configuredInstructionsRoot && path.relative(rootLexical, path.join(projectRoot, 'agents')) === '')
        snapshot.primarySkills = new Set(snapshot.skills);
    if (mode === 'merge' || (mode === 'fallback' && (!configuredInstructionsRoot || excludedRoot))) {
        await discoverWorkspaceSources(projectRoot, snapshot, diagnostics, ruleOptions, skillOptions);
    }
    snapshot.rules.sort((a, b) => compare(areaOrder(a.area), areaOrder(b.area)) || compare(a.sourcePath, b.sourcePath));
    snapshot.skills.sort((a, b) => compare(a.name, b.name) || compare(a.sourcePath, b.sourcePath));
    snapshot.complete = !diagnostics.some(
        ({ code, message }) =>
            [
                'instructions-root',
                'area-config',
                'missing-area',
                'skills-folder',
                'skill-folder',
                'skill-file',
                'file-discovery',
                'commands-folder'
            ].includes(code) && /EACCES|EPERM|EIO|EMFILE|ENFILE/.test(message)
    );
    snapshot.rulesComplete = !diagnostics.some(
        ({ code, message }) =>
            code === 'rule-read' || (['rules-folder', 'file-discovery'].includes(code) && /EACCES|EPERM|EIO|EMFILE|ENFILE/.test(message))
    );
    return snapshot;
}

async function discoverWorkspaceSources(
    projectRoot: string,
    snapshot: ProjectDiscoverySnapshot,
    diagnostics: RouterDiagnostic[],
    ruleOptions: RuleDiscoveryOptions,
    skillOptions: SkillDiscoveryOptions
): Promise<void> {
    for (const name of ['AGENTS.md', 'AGENT.md', 'CLAUDE.md', '.cursorrules']) {
        await addRuleFile(path.join(projectRoot, name), 'global', projectRoot, snapshot.rules, diagnostics, true, {
            sourceVendor: 'root-file',
            forceAlwaysApply: true,
            ...ruleOptions
        });
    }

    const cursor = path.join(projectRoot, '.cursor');
    await collectRules(path.join(cursor, 'rules'), 'global', projectRoot, snapshot.rules, diagnostics, {
        sourceVendor: 'cursor',
        ...ruleOptions
    });
    await collectSkills(path.join(cursor, 'skills'), 'global', projectRoot, snapshot.skills, diagnostics, skillOptions);

    const claude = path.join(projectRoot, '.claude');
    await addRuleFile(path.join(claude, 'CLAUDE.md'), 'global', projectRoot, snapshot.rules, diagnostics, true, {
        sourceVendor: 'claude',
        forceAlwaysApply: true,
        ...ruleOptions
    });
    await collectRules(path.join(claude, 'rules'), 'global', projectRoot, snapshot.rules, diagnostics, {
        sourceVendor: 'claude',
        ...ruleOptions
    });
    await collectSkills(path.join(claude, 'skills'), 'global', projectRoot, snapshot.skills, diagnostics, skillOptions);
    await collectCommandSkills(path.join(claude, 'commands'), projectRoot, snapshot.skills, diagnostics, skillOptions);

    const codex = path.join(projectRoot, '.codex');
    const codexRules = { sourceVendor: 'codex' as const, defaultAlwaysApply: true, ...ruleOptions };
    await collectRules(path.join(codex, 'rules'), 'global', projectRoot, snapshot.rules, diagnostics, codexRules);
    await collectTopLevelRules(codex, 'global', projectRoot, snapshot.rules, diagnostics, codexRules);
    await collectSkills(path.join(codex, 'skills'), 'global', projectRoot, snapshot.skills, diagnostics, skillOptions);
}

// Не подменяем выбор DSH порядком обхода дополнительных каталогов.
export function projectSkills(snapshot: ProjectDiscoverySnapshot): DiscoveredSkill[] {
    if (!snapshot.complete) return [];
    const grouped = Map.groupBy(
        snapshot.skills.filter(skill => skill.enabled),
        skill => skill.name
    );
    return [...grouped.values()].flatMap(group => {
        const preferred = group.filter(skill => snapshot.primarySkills.has(skill));
        const candidates = preferred.length ? preferred : group;
        // При неоднозначности не перекрываем результат штатного каталога, включая отсутствие имени.
        return candidates.length === 1 ? candidates : [];
    });
}

/** Load a skill's full body only after the native DSH loader asks for it. */
export async function loadSkillDefinition(
    snapshot: ProjectDiscoverySnapshot,
    settings: ProjectSettings,
    locator: SkillLocator
): Promise<DiscoveredSkill | undefined> {
    const canonicalRoot = snapshot.projectRoot;
    if (!canonicalRoot) return undefined;
    const current = projectSkills(snapshot).find(skill => skill.name === locator.name && skill.sourcePath === locator.sourcePath);
    if (!current || (locator?.primary !== undefined && snapshot.primarySkills.has(current) !== locator.primary)) return undefined;
    try {
        const canonicalFile = await realpath(current.filePath);
        if (
            !inside(canonicalRoot, canonicalFile) ||
            (snapshot.areasConfigValid && matchInstructionRedirect([posixRelative(canonicalRoot, canonicalFile)], settings))
        )
            return undefined;
        const text = await readFile(canonicalFile, 'utf8');
        const { metadata, content } = parseInstruction(text, 'skill');
        if (!metadata.enabled) return undefined;
        return {
            ...current,
            description: metadata.description,
            ...(metadata.whenToUse === undefined ? {} : { whenToUse: metadata.whenToUse }),
            invocation: {
                modelInvocable: metadata.modelInvocable,
                userInvocable: metadata.userInvocable
            },
            ...(metadata.metadata === undefined ? {} : { metadata: metadata.metadata }),
            content
        };
    } catch {
        return undefined;
    }
}

export { diagnosePath, renderRules, selectRules } from './ruleSelector.ts';
