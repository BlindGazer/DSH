import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DiscoveredSkill, RouterDiagnostic } from '../../shared/models/RouterModels.ts';
import { discoverProject, loadSkillDefinition, projectSkills } from './discovery.ts';
import { diagnostic, inside, posixRelative, safeDirectory } from './discoveryFs.ts';
import { matchInstructionRedirect } from './instructionRedirection.ts';
import type { RouterStore } from './store.ts';

const PROVIDER_NAME = 'agents-router-project';
const PROJECT_AGENTS_RANK = 200;
const noop = (): void => {};

interface CancellationSignal {
    throwIfAborted(): void;
}

interface SkillSummary {
    readonly path?: string;
    readonly name: string;
    readonly description?: string | undefined;
    readonly whenToUse?: string;
    readonly invocation?: DiscoveredSkill['invocation'];
    readonly source?: string;
    readonly provider?: string;
    readonly resourceBase?: { readonly kind: string; readonly path?: string; readonly host?: string };
}

interface ProjectSkillCandidate extends SkillSummary {
    readonly rank: number;
    readonly locator: {
        readonly name: string;
        readonly sourcePath: string;
        readonly filePath?: string;
        readonly primary?: boolean;
        readonly fallbackProvider?: string;
        readonly blocked?: boolean;
    };
    readonly metadata?: DiscoveredSkill['metadata'];
}

interface ProjectSkill extends SkillSummary {
    readonly content: string | undefined;
    readonly metadata?: DiscoveredSkill['metadata'];
}

interface ProviderOptions {
    readonly host?: string;
    readonly cwd?: string;
    readonly signal?: CancellationSignal;
}

interface SkillProviderControl {
    readonly signal: CancellationSignal;
    invalidate(): void;
}

interface NativeFiles {
    list(options: CatalogOptions): Promise<SkillSummary[] | { candidates: SkillSummary[]; complete: boolean }>;
    get(candidate: SkillSummary, options: CatalogOptions): Promise<ProjectSkill | undefined>;
}

interface NativeFilesystemModule {
    FileSystemSkillProvider: new (
        ctx: SkillProviderScope,
        control: SkillProviderControl,
        config: { includeDefaultRoots: false; customSkillDirs: string[]; watch: false }
    ) => NativeFiles;
}

// Без cwd DSH пропускает оба проектных каталога. Читаем только оставшийся корень тем же провайдером Host.
async function openProjectFiles(scope: SkillProviderScope, control: SkillProviderControl, directory: string) {
    const moduleName: string = '@deepseek-ai/dsh-skill-filesystem';
    const { FileSystemSkillProvider }: NativeFilesystemModule = await import(moduleName);
    control.signal.throwIfAborted();
    return new FileSystemSkillProvider(scope, control, { includeDefaultRoots: false, customSkillDirs: [directory], watch: false });
}

export interface SkillProviderScope {
    readonly skills: {
        registerProvider(
            factory: (control: SkillProviderControl) => {
                readonly name: string;
                list(options: ProviderOptions): Promise<{ readonly candidates: ProjectSkillCandidate[]; readonly complete: boolean }>;
                get(candidate: ProjectSkillCandidate, options: ProviderOptions): Promise<ProjectSkill | undefined>;
            }
        ): void;
    };
}

interface CatalogOptions {
    readonly cwd?: string;
    readonly scope?: object | undefined;
    readonly signal?: CancellationSignal | undefined;
}

export interface SkillHostContext {
    readonly skills: {
        snapshot(options: CatalogOptions): Promise<{ readonly complete: boolean; readonly skills: readonly SkillSummary[] }>;
        get?(name: string, options: CatalogOptions): Promise<ProjectSkill | undefined>;
    };
}

function samePolicy(left: SkillSummary, right: SkillSummary) {
    return (
        left.invocation?.modelInvocable === right.invocation?.modelInvocable &&
        left.invocation?.userInvocable === right.invocation?.userInvocable
    );
}

function matchesFallback(candidate: ProjectSkillCandidate, skill: SkillSummary) {
    return (
        candidate.name === skill.name &&
        candidate.path === skill.path &&
        candidate.locator.fallbackProvider === skill.provider &&
        candidate.source === skill.source &&
        samePolicy(candidate, skill)
    );
}

export function registerSkillsProvider(
    scope: SkillProviderScope,
    rootContext: SkillHostContext,
    binding: string | { readonly projectRoot: string; validatedIsolationRoot?: string | undefined },
    store: RouterStore,
    reportDiagnostics: (items: RouterDiagnostic[]) => Promise<RouterDiagnostic[]> = async () => [],
    parentScope?: () => object | false | undefined,
    openFiles: (ctx: SkillProviderScope, control: SkillProviderControl, directory: string) => Promise<NativeFiles> = openProjectFiles
): () => void {
    const session = typeof binding === 'string' ? { projectRoot: binding, validatedIsolationRoot: undefined } : binding;
    const { projectRoot } = session;
    const inProject = async ({ cwd, host }: ProviderOptions) => {
        if (host !== undefined) return false;
        if (!cwd || cwd === projectRoot) return true;
        const current = await realpath(cwd).catch(() => undefined);
        if (!current || !inside(projectRoot, current)) return false;
        // Вложенный checkout имеет собственный каталог DSH, даже если его путь внутри проекта.
        for (let dir = current; path.relative(projectRoot, dir); dir = path.dirname(dir)) {
            // Как в RC1, недоступный маркер или оборванная ссылка не останавливают поиск корня.
            if (await stat(path.join(dir, '.git')).catch(() => undefined)) return false;
        }
        return true;
    };
    let invalidate = noop;
    scope.skills.registerProvider(control => {
        invalidate = control.invalidate;
        let files: Promise<NativeFiles> | undefined;
        const directory = path.join(projectRoot, '.agents', 'skills');
        const ensureActive = (options: ProviderOptions) => {
            options.signal?.throwIfAborted();
            control.signal.throwIfAborted();
        };
        const select = async (options: ProviderOptions, requested?: ProjectSkillCandidate) => {
            const { settings } = await store.loadProjectSettings(projectRoot);
            const snapshot = await discoverProject(projectRoot, settings, session.validatedIsolationRoot);
            ensureActive(options);
            session.validatedIsolationRoot = snapshot.validatedIsolationRoot;
            if (!requested) await reportDiagnostics(snapshot.diagnostics);
            ensureActive(options);
            const selected = projectSkills(snapshot);
            const isolate = snapshot.validatedIsolationRoot && settings.redirectInstructionDirectories;
            const needsCatalog = isolate || selected.some(skill => !snapshot.primarySkills.has(skill));
            // Область пресета включает глобальные навыки, но не вызывает провайдер агента повторно.
            const parent = needsCatalog ? parentScope?.() : undefined;
            const base = { scope: parent || undefined, signal: options.signal };
            const native = needsCatalog
                ? await rootContext.skills.snapshot({ ...base, cwd: options.cwd ?? projectRoot })
                : { skills: [], complete: true };
            ensureActive(options);
            const excluded = (skill: SkillSummary) => {
                if (!isolate || skill.resourceBase?.host) return false;
                const paths = [skill.path, skill.resourceBase?.path].flatMap(file =>
                    file && inside(projectRoot, file) ? [posixRelative(projectRoot, file)] : []
                );
                if (skill.source === 'project-agents') paths.push('.agents/skills');
                if (skill.source === 'project-dsh') paths.push('.dsh/skills');
                return matchInstructionRedirect(paths, settings) !== undefined;
            };
            const blocked = new Map(native.skills.filter(excluded).map(skill => [skill.name, skill]));
            const occupied = new Set(native.skills.filter(skill => !blocked.has(skill.name)).map(skill => skill.name));
            for (const skill of selected) if (snapshot.primarySkills.has(skill)) blocked.delete(skill.name);
            let complete = snapshot.complete && native.complete && parent !== false;
            const replacements = new Map<string, SkillSummary>();
            const projectFiles = new Map<string, SkillSummary>();
            // В RC1 только project-dsh может скрыть project-agents, а проект выше пользовательских источников.
            if (complete && [...blocked.values()].some(skill => skill.source === 'project-dsh')) {
                const issues: RouterDiagnostic[] = [];
                const allowed = await safeDirectory(
                    directory,
                    projectRoot,
                    issues,
                    'skills-folder',
                    true,
                    relative => matchInstructionRedirect([relative], settings) !== undefined
                );
                if (allowed) {
                    try {
                        files ??= openFiles(scope, control, directory);
                        const result = await (await files).list(base);
                        complete = Array.isArray(result) || result.complete;
                        for (const item of Array.isArray(result) ? result : result.candidates) {
                            if (
                                blocked.get(item.name)?.source !== 'project-dsh' ||
                                projectFiles.has(item.name) ||
                                !item.path ||
                                !inside(projectRoot, item.path) ||
                                excluded(item)
                            )
                                continue;
                            projectFiles.set(item.name, item);
                            replacements.set(item.name, { ...item, source: 'project-agents' });
                        }
                    } catch (error) {
                        ensureActive(options);
                        issues.push(diagnostic('skills-folder', '.agents/skills', error instanceof Error ? error.message : String(error)));
                    }
                }
                if (issues.length) {
                    complete = false;
                    await reportDiagnostics(issues);
                }
            }
            if (complete && blocked.size > replacements.size) {
                const fallback = await rootContext.skills.snapshot(base);
                complete = fallback.complete;
                for (const item of fallback.skills) {
                    if (blocked.has(item.name) && !replacements.has(item.name) && !excluded(item)) replacements.set(item.name, item);
                }
            }
            ensureActive(options);
            const candidates = selected
                .filter(
                    skill => snapshot.primarySkills.has(skill) || (complete && !occupied.has(skill.name) && !replacements.has(skill.name))
                )
                .map(
                    (skill): ProjectSkillCandidate => ({
                        path: skill.filePath,
                        name: skill.name,
                        description: skill.description,
                        ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
                        invocation: skill.invocation,
                        source: 'project-agents',
                        provider: PROVIDER_NAME,
                        resourceBase: { kind: 'directory', path: path.dirname(skill.filePath) },
                        rank: PROJECT_AGENTS_RANK,
                        locator: {
                            name: skill.name,
                            sourcePath: skill.sourcePath,
                            filePath: skill.filePath,
                            primary: snapshot.primarySkills.has(skill)
                        },
                        ...(skill.metadata ? { metadata: skill.metadata } : {})
                    })
                );
            for (const candidate of candidates) blocked.delete(candidate.name);
            for (const name of blocked.keys()) {
                const replacement = complete ? replacements.get(name) : undefined;
                const common = { name, provider: PROVIDER_NAME, rank: PROJECT_AGENTS_RANK };
                if (replacement?.provider && replacement.invocation && rootContext.skills.get) {
                    candidates.push({
                        ...replacement,
                        ...common,
                        locator: { name, sourcePath: replacement.path ?? '', fallbackProvider: replacement.provider }
                    });
                } else {
                    // В RC1 отсутствие кандидата открывает доступ к скрытому источнику родительского пресета.
                    candidates.push({
                        ...common,
                        source: 'excluded',
                        description: name,
                        invocation: { modelInvocable: false, userInvocable: false },
                        locator: { name, sourcePath: '', blocked: true }
                    });
                }
            }
            let delegated: ProjectSkill | undefined;
            if (requested?.locator.fallbackProvider && complete && blocked.has(requested.name)) {
                const replacement = replacements.get(requested.name);
                if (replacement && matchesFallback(requested, replacement)) {
                    const project = projectFiles.get(requested.name);
                    const loaded = project ? await (await files)?.get(project, base) : await rootContext.skills.get?.(requested.name, base);
                    ensureActive(options);
                    const definition = loaded && project ? { ...loaded, source: 'project-agents' } : loaded;
                    if (definition && !excluded(definition) && matchesFallback(requested, definition)) delegated = definition;
                }
            }
            return { candidates, complete, delegated, settings, snapshot };
        };
        return {
            name: PROVIDER_NAME,
            async list(options) {
                ensureActive(options);
                if (!(await inProject(options))) return { candidates: [], complete: true };
                const { candidates, complete } = await select(options);
                return { candidates, complete };
            },
            async get(candidate, options) {
                ensureActive(options);
                if (!(await inProject(options))) return undefined;
                const result = candidate.locator.primary ? undefined : await select(options, candidate);
                if (candidate.locator.blocked) {
                    // Не загружаем другую копию по старому отказу. Следующий запрос получит новые права.
                    if (!result?.candidates.some(item => item.name === candidate.name && item.locator.blocked)) control.invalidate();
                    return undefined;
                }
                if (result && candidate.locator.fallbackProvider) {
                    if (!result.delegated) control.invalidate();
                    return result.delegated;
                }
                if (
                    result &&
                    !result.candidates.some(
                        item =>
                            item.name === candidate.name &&
                            item.locator.sourcePath === candidate.locator.sourcePath &&
                            !item.locator.fallbackProvider &&
                            !item.locator.blocked
                    )
                ) {
                    control.invalidate();
                    return undefined;
                }
                const { settings } = result ?? (await store.loadProjectSettings(projectRoot));
                const snapshot = result?.snapshot ?? (await discoverProject(projectRoot, settings, session.validatedIsolationRoot));
                const definition = await loadSkillDefinition(snapshot, settings, candidate.locator);
                ensureActive(options);
                if (!definition || !samePolicy(candidate, definition)) {
                    control.invalidate();
                    return undefined;
                }
                return {
                    path: definition.filePath,
                    name: definition.name,
                    description: definition.description,
                    ...(definition.whenToUse ? { whenToUse: definition.whenToUse } : {}),
                    invocation: definition.invocation,
                    source: 'project-agents',
                    provider: PROVIDER_NAME,
                    resourceBase: { kind: 'directory', path: path.dirname(definition.filePath) },
                    content: definition.content,
                    ...(definition.metadata ? { metadata: definition.metadata } : {})
                };
            }
        };
    });
    return invalidate;
}
