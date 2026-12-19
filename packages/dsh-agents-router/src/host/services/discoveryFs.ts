import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
    AreaDefinition,
    DiscoveredRule,
    DiscoveredSkill,
    ProjectSettings,
    RouterDiagnostic,
    SourceVendor
} from '../../shared/models/RouterModels.ts';
import { parentsAvailable } from './areaHierarchy.ts';
import { parseInstruction, type RuleParseContext, readSkillMetadata } from './frontmatter.ts';

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface DiscoveryOptions {
    readonly allowExternal?: boolean;
    readonly excluded?: (relativePath: string, identity?: string) => boolean;
    readonly excludedReplacement?: (file: string, canonical: string, identity: string) => Promise<boolean>;
}

export interface RuleDiscoveryOptions extends DiscoveryOptions {
    readonly sourceVendor?: SourceVendor;
    readonly forceAlwaysApply?: boolean;
    readonly defaultAlwaysApply?: boolean;
    readonly seenFiles?: Set<string>;
    readonly ruleKeyAllowed?: (filePath: string) => boolean;
}

export async function discoverAreaFolders(
    instructionsRoot: string,
    areas: Map<string, AreaDefinition>,
    settings: ProjectSettings,
    projectRoot: string,
    diagnostics: RouterDiagnostic[],
    { excluded, allowExternal }: DiscoveryOptions
): Promise<void> {
    const reserved = new Set(['dsh', settings.rulesFolder.toLowerCase(), settings.skillsFolder.toLowerCase()]);
    const entries = await readdir(instructionsRoot, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        if (reserved.has(entry.name.toLowerCase())) continue;
        if (![...areas.keys()].some(name => name.split('/')[0] === entry.name)) {
            diagnostics.push(
                diagnostic(
                    'unconfigured-area',
                    posixRelative(projectRoot, path.join(instructionsRoot, entry.name)),
                    'unconfigured area folder is ignored'
                )
            );
        }
    }
    for (const [name, area] of areas) {
        if (!area.enabled || !parentsAvailable(area, areas)) {
            area.available = false;
            continue;
        }
        const folder = path.join(instructionsRoot, ...name.split('/'));
        area.directory = folder;
        area.available = Boolean(await safeDirectory(folder, projectRoot, diagnostics, 'missing-area', false, excluded, allowExternal));
    }
    for (const [name, area] of areas) {
        if (!area.available || !area.directory) continue;
        let children: Dirent[];
        try {
            children = await readdir(area.directory, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of children) {
            if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
            if (reserved.has(entry.name.toLowerCase()) || areas.has(`${name}/${entry.name}`)) continue;
            diagnostics.push(
                diagnostic(
                    'unconfigured-area',
                    posixRelative(projectRoot, path.join(area.directory, entry.name)),
                    'unconfigured area folder is ignored'
                )
            );
        }
    }
}

export async function addRuleFile(
    filePath: string,
    area: string,
    projectRoot: string,
    rules: DiscoveredRule[],
    diagnostics: RouterDiagnostic[],
    optional: boolean,
    options: RuleDiscoveryOptions = {}
): Promise<void> {
    if (options.excluded?.(posixRelative(projectRoot, filePath))) return;
    const existing = await findCaseInsensitiveEntry(
        path.dirname(filePath),
        path.basename(filePath),
        diagnostics,
        projectRoot,
        options,
        'rule-read'
    );
    if (!existing) {
        if (!optional)
            diagnostics.push(diagnostic('missing-rule-folder', posixRelative(projectRoot, filePath), 'configured rule source is missing'));
        return;
    }
    await parseRuleFile(existing, area, projectRoot, rules, diagnostics, options);
}

export async function collectRules(
    directory: string,
    area: string,
    projectRoot: string,
    rules: DiscoveredRule[],
    diagnostics: RouterDiagnostic[],
    options: RuleDiscoveryOptions = {}
): Promise<void> {
    for (const file of await collectMarkdown(directory, projectRoot, diagnostics, options))
        await parseRuleFile(file, area, projectRoot, rules, diagnostics, options);
}

export async function collectTopLevelRules(
    directory: string,
    area: string,
    projectRoot: string,
    rules: DiscoveredRule[],
    diagnostics: RouterDiagnostic[],
    options: RuleDiscoveryOptions = {}
): Promise<void> {
    const { excluded, allowExternal } = options;
    const canonicalDirectory = await safeDirectory(directory, projectRoot, diagnostics, 'rules-folder', true, excluded, allowExternal);
    if (!canonicalDirectory) return;
    let entries: Dirent[];
    try {
        entries = await readdir(canonicalDirectory, { withFileTypes: true });
    } catch (error) {
        diagnostics.push(
            diagnostic(
                'rules-folder',
                posixRelative(projectRoot, directory),
                `cannot list rules: ${error instanceof Error ? error.message : String(error)}`
            )
        );
        return;
    }
    const files = entries
        .filter(entry => (entry.isFile() || entry.isSymbolicLink()) && /\.(?:md|mdc)$/i.test(entry.name))
        .map(entry => path.join(directory, entry.name))
        .toSorted(compare);
    for (const file of files) await parseRuleFile(file, area, projectRoot, rules, diagnostics, options);
}

async function parseRuleFile(
    filePath: string,
    area: string,
    projectRoot: string,
    rules: DiscoveredRule[],
    diagnostics: RouterDiagnostic[],
    options: RuleDiscoveryOptions
): Promise<void> {
    const sourcePath = posixRelative(projectRoot, filePath);
    if (options.excluded?.(sourcePath) || options.ruleKeyAllowed?.(filePath) === false) return;
    let canonical: string;
    let text: string;
    try {
        canonical = await realpath(filePath);
        if (!options.allowExternal && !inside(projectRoot, canonical)) {
            diagnostics.push(diagnostic('rule-file', sourcePath, 'symbolic link points outside the project'));
            return;
        }
        const identity = await fileIdentity(canonical);
        if (options.excluded?.(posixRelative(projectRoot, canonical), identity) || options.seenFiles?.has(identity)) return;
        if (await options.excludedReplacement?.(filePath, canonical, identity)) return;
        options.seenFiles?.add(identity);
        text = await readFile(canonical, 'utf8');
    } catch (error) {
        const code = instructionErrorCode('rule-read', error instanceof Error ? error : undefined);
        diagnostics.push(diagnostic(code, sourcePath, error instanceof Error ? error.message : String(error)));
        return;
    }
    try {
        const context: RuleParseContext = {
            sourcePath,
            sourceVendor: options.sourceVendor ?? 'agents',
            ...(options.forceAlwaysApply === undefined ? {} : { forceAlwaysApply: options.forceAlwaysApply }),
            ...(options.defaultAlwaysApply === undefined ? {} : { defaultAlwaysApply: options.defaultAlwaysApply })
        };
        const { metadata, content } = parseInstruction(text, 'rule', context);
        const hash = digest(text);
        rules.push({
            id: `${sourcePath}:${hash}`,
            hash,
            sourcePath,
            filePath,
            canonicalPath: canonical,
            area,
            ...metadata,
            content
        });
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        diagnostics.push(diagnostic('rule-file', sourcePath, errorMessage));
    }
}

export interface SkillDiscoveryOptions extends DiscoveryOptions {
    readonly seenFiles: Set<string>;
    readonly identities: Map<string, string>;
    readonly excluded: NonNullable<DiscoveryOptions['excluded']>;
}

export async function collectCommandSkills(
    directory: string,
    projectRoot: string,
    skills: DiscoveredSkill[],
    diagnostics: RouterDiagnostic[],
    options: SkillDiscoveryOptions
): Promise<void> {
    for (const filePath of await collectMarkdown(directory, projectRoot, diagnostics, options, 'commands-folder')) {
        try {
            const canonicalFile = await resolveSkillFile(filePath, projectRoot, options);
            if (!canonicalFile) continue;
            const metadata = await readSkillMetadata(canonicalFile);
            const commandPath = path.relative(directory, filePath).replace(/\.(?:md|mdc)$/i, '');
            const fallbackName = commandPath.split(path.sep).join('-').toLowerCase();
            const name = metadata.name ?? fallbackName;
            if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
                diagnostics.push(
                    diagnostic(
                        'skill-name',
                        posixRelative(projectRoot, filePath),
                        'command name must use lowercase letters, digits, and hyphens'
                    )
                );
                continue;
            }
            const fileInfo = await stat(canonicalFile);
            const hash = digest(`${metadata.description}\0${metadata.whenToUse ?? ''}\0${fileInfo.size}\0${fileInfo.mtimeMs}`);
            skills.push({
                name,
                folderName: name,
                sourcePath: posixRelative(projectRoot, filePath),
                filePath,
                area: 'global',
                description: metadata.description,
                ...(metadata.whenToUse === undefined ? {} : { whenToUse: metadata.whenToUse }),
                enabled: metadata.enabled,
                invocation: {
                    modelInvocable: metadata.modelInvocable,
                    userInvocable: metadata.userInvocable
                },
                ...(metadata.metadata === undefined ? {} : { metadata: metadata.metadata }),
                hash,
                ...(metadata.license === undefined ? {} : { license: metadata.license }),
                ...(metadata.compatibility === undefined ? {} : { compatibility: metadata.compatibility }),
                ...(metadata['allowed-tools'] === undefined ? {} : { 'allowed-tools': metadata['allowed-tools'] })
            });
        } catch (error) {
            diagnostics.push(
                diagnostic('skill-file', posixRelative(projectRoot, filePath), error instanceof Error ? error.message : String(error))
            );
        }
    }
}

async function resolveSkillFile(filePath: string, projectRoot: string, options: SkillDiscoveryOptions): Promise<string | undefined> {
    if (options.excluded(posixRelative(projectRoot, filePath))) return;
    const canonical = await realpath(filePath);
    if (!options.allowExternal && !inside(projectRoot, canonical)) throw new Error('symbolic link points outside the project');
    const identity = await fileIdentity(canonical);
    if (options.excluded(posixRelative(projectRoot, canonical), identity) || options.seenFiles.has(identity)) return;
    if (await options.excludedReplacement?.(filePath, canonical, identity)) return;
    options.seenFiles.add(identity);
    options.identities.set(filePath, identity);
    return canonical;
}

export async function collectSkills(
    directory: string,
    area: string,
    projectRoot: string,
    skills: DiscoveredSkill[],
    diagnostics: RouterDiagnostic[],
    options: SkillDiscoveryOptions
): Promise<void> {
    const { excluded, allowExternal } = options;
    const canonical = await safeDirectory(directory, projectRoot, diagnostics, 'skills-folder', true, excluded, allowExternal);
    if (!canonical) return;
    let entries: Dirent[];
    try {
        entries = await readdir(canonical, { withFileTypes: true });
    } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
            diagnostics.push(
                diagnostic(
                    'skills-folder',
                    posixRelative(projectRoot, directory),
                    `cannot list skills: ${error instanceof Error ? error.message : String(error)}`
                )
            );
        return;
    }
    for (const entry of entries.toSorted((a, b) => compare(a.name, b.name))) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)) {
            diagnostics.push(
                diagnostic(
                    'skill-name',
                    posixRelative(projectRoot, path.join(directory, entry.name)),
                    'skill folder name must use lowercase letters, digits, and hyphens'
                )
            );
            continue;
        }
        const skillDir = path.join(directory, entry.name);
        if (!(await safeDirectory(skillDir, projectRoot, diagnostics, 'skill-folder', false, excluded, allowExternal))) continue;
        const skillFile = await findCaseInsensitiveEntry(skillDir, 'SKILL.md', diagnostics, projectRoot, options);
        if (!skillFile) continue;
        try {
            const canonicalFile = await resolveSkillFile(skillFile, projectRoot, options);
            if (!canonicalFile) continue;
            const metadata = await readSkillMetadata(canonicalFile);
            const fileInfo = await stat(canonicalFile);
            const name = area === 'global' ? entry.name : `${area.replaceAll('/', '-')}-${entry.name}`;
            const hash = digest(`${metadata.description}\0${metadata.whenToUse ?? ''}\0${fileInfo.size}\0${fileInfo.mtimeMs}`);
            skills.push({
                name,
                folderName: entry.name,
                sourcePath: posixRelative(projectRoot, skillFile),
                filePath: skillFile,
                area,
                description: metadata.description,
                ...(metadata.whenToUse === undefined ? {} : { whenToUse: metadata.whenToUse }),
                enabled: metadata.enabled,
                invocation: {
                    modelInvocable: metadata.modelInvocable,
                    userInvocable: metadata.userInvocable
                },
                ...(metadata.metadata === undefined ? {} : { metadata: metadata.metadata }),
                hash,
                ...(metadata.license === undefined ? {} : { license: metadata.license }),
                ...(metadata.compatibility === undefined ? {} : { compatibility: metadata.compatibility }),
                ...(metadata['allowed-tools'] === undefined ? {} : { 'allowed-tools': metadata['allowed-tools'] })
            });
        } catch (error) {
            diagnostics.push(
                diagnostic('skill-file', posixRelative(projectRoot, skillFile), error instanceof Error ? error.message : String(error))
            );
        }
    }
}

async function collectMarkdown(
    directory: string,
    projectRoot: string,
    diagnostics: RouterDiagnostic[],
    { excluded, allowExternal }: DiscoveryOptions,
    folderCode = 'rules-folder'
): Promise<string[]> {
    const files: string[] = [];
    const seenDirectories = new Set();
    const seenFiles = new Set();
    await walk(directory);
    return files.toSorted(compare);

    function sourceFailure(file: string, error: Error | string, fallback: 'rule-file' | 'symlink'): void {
        const kind = folderCode === 'commands-folder' ? folderCode : isReadFailure(error) ? 'rule-read' : fallback;
        const code = instructionErrorCode(kind, error instanceof Error ? error : undefined);
        diagnostics.push(diagnostic(code, posixRelative(projectRoot, file), error instanceof Error ? error.message : error));
    }

    async function walk(current: string, viaSymlink = false): Promise<void> {
        const canonical = await safeDirectory(current, projectRoot, diagnostics, folderCode, true, excluded, allowExternal);
        if (!canonical) return;
        if (seenDirectories.has(canonical)) {
            if (viaSymlink)
                diagnostics.push(
                    diagnostic('symlink-cycle', posixRelative(projectRoot, current), 'cyclic or duplicate directory link skipped')
                );
            return;
        }
        seenDirectories.add(canonical);
        let entries: Dirent[];
        try {
            entries = await readdir(canonical, { withFileTypes: true });
        } catch (error) {
            diagnostics.push(
                diagnostic(
                    folderCode,
                    posixRelative(projectRoot, current),
                    `cannot list directory: ${error instanceof Error ? error.message : String(error)}`
                )
            );
            return;
        }
        for (const entry of entries.toSorted((a, b) => compare(a.name, b.name))) {
            const candidate = path.join(current, entry.name);
            if (entry.isDirectory()) {
                await walk(candidate);
                continue;
            }
            if (entry.isSymbolicLink()) {
                try {
                    const target = await realpath(candidate);
                    if (!allowExternal && !inside(projectRoot, target)) throw new Error('symbolic link points outside the project');
                    if (excluded?.(posixRelative(projectRoot, target))) continue;
                    const info = await stat(target);
                    if (info.isDirectory()) await walk(candidate, true);
                    else if (info.isFile()) await addFile(candidate, target);
                } catch (error) {
                    sourceFailure(candidate, error instanceof Error ? error : String(error), 'symlink');
                }
            } else if (entry.isFile()) await addFile(candidate, candidate);
        }
    }

    async function addFile(displayPath: string, targetPath: string): Promise<void> {
        if (!/\.(?:md|mdc)$/i.test(displayPath)) return;
        try {
            const canonical = await realpath(targetPath);
            if (!allowExternal && !inside(projectRoot, canonical)) throw new Error('symbolic link points outside the project');
            if (
                excluded?.(posixRelative(projectRoot, displayPath)) ||
                excluded?.(posixRelative(projectRoot, canonical)) ||
                seenFiles.has(canonical)
            )
                return;
            seenFiles.add(canonical);
            files.push(displayPath);
        } catch (error) {
            sourceFailure(displayPath, error instanceof Error ? error : String(error), 'rule-file');
        }
    }
}

export async function safeDirectory(
    candidate: string,
    projectRoot: string,
    diagnostics: RouterDiagnostic[],
    code: string,
    quietMissing = false,
    excluded?: DiscoveryOptions['excluded'],
    allowExternal = false,
    onReadFailure?: () => void
): Promise<string | undefined> {
    if (excluded?.(`${posixRelative(projectRoot, candidate)}/`)) return;
    try {
        const canonical = await realpath(candidate);
        if (!allowExternal && !inside(projectRoot, canonical)) throw new Error('symbolic link points outside the project');
        if (excluded?.(`${posixRelative(projectRoot, canonical)}/`)) return;
        if (!(await stat(canonical)).isDirectory()) throw new Error('expected a directory');
        return canonical;
    } catch (error) {
        if (error instanceof Error && isReadFailure(error)) onReadFailure?.();
        if (!(quietMissing && error instanceof Error && 'code' in error && error.code === 'ENOENT'))
            diagnostics.push(
                diagnostic(
                    instructionErrorCode(code, error instanceof Error ? error : undefined),
                    posixRelative(projectRoot, candidate),
                    error instanceof Error ? error.message : String(error)
                )
            );
        return undefined;
    }
}

export function isReadFailure(error: Error | string): boolean {
    return error instanceof Error && 'code' in error && ['EACCES', 'EPERM', 'EIO', 'EMFILE', 'ENFILE'].includes(String(error.code));
}

export async function findCaseInsensitiveEntry(
    directory: string,
    wanted: string,
    diagnostics: RouterDiagnostic[],
    projectRoot: string,
    { excluded, allowExternal }: DiscoveryOptions = {},
    readFailureCode: 'file-discovery' | 'rule-read' = 'file-discovery'
): Promise<string | undefined> {
    let entries: string[];
    const canonicalDirectory = await safeDirectory(directory, projectRoot, diagnostics, 'file-discovery', true, excluded, allowExternal);
    if (!canonicalDirectory) return;
    try {
        entries = await readdir(canonicalDirectory);
    } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
            diagnostics.push(
                diagnostic('file-discovery', posixRelative(projectRoot, directory), error instanceof Error ? error.message : String(error))
            );
        return undefined;
    }
    const matches = entries.filter(name => name.toLowerCase() === wanted.toLowerCase()).toSorted(compare);
    if (matches.length > 1) {
        diagnostics.push(
            diagnostic('case-collision', posixRelative(projectRoot, directory), `multiple case variants of ${wanted}; none selected`)
        );
        return undefined;
    }
    const match = matches[0];
    if (!match) {
        if (wanted === 'SKILL.md')
            diagnostics.push(
                diagnostic('instruction-file-missing', posixRelative(projectRoot, directory), 'missing SKILL.md; skill is ignored')
            );
        return;
    }
    const filePath = path.join(directory, match);
    try {
        const canonical = await realpath(filePath);
        if (!allowExternal && !inside(projectRoot, canonical)) throw new Error('symbolic link points outside the project');
        if (excluded?.(posixRelative(projectRoot, canonical))) return;
        if (!(await stat(canonical)).isFile()) throw new Error('expected a file');
        return filePath;
    } catch (error) {
        const code = error instanceof Error && isReadFailure(error) ? readFailureCode : 'file-discovery';
        const issue = instructionErrorCode(code, error instanceof Error ? error : undefined);
        diagnostics.push(diagnostic(issue, posixRelative(projectRoot, filePath), error instanceof Error ? error.message : String(error)));
        return undefined;
    }
}

export function inside(root: string, target: string): boolean {
    const rel = path.relative(root, target);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function posixRelative(root: string, target: string): string {
    return (inside(root, target) ? path.relative(root, target) : target).split(path.sep).join('/');
}

export function areaOrder(area: string): string {
    return area === 'global' ? '' : area;
}

export async function fileIdentity(filePath: string): Promise<string> {
    const info = await stat(filePath, { bigint: true });
    if (!info.isFile()) throw new Error('expected a file');
    return info.ino === 0n ? filePath : `${info.dev}:${info.ino}`;
}

function instructionErrorCode(code: string, error: Error | undefined): string {
    if (code.startsWith('instructions-root')) return code;
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR', 'ELOOP'].some(value => value === error.code)) {
        return 'instruction-file-missing';
    }
    return code;
}

function digest(value: string): string {
    return createHash('sha256').update(value).digest('hex');
}

export function diagnostic(code: string, target: string, message: string): RouterDiagnostic {
    return { code, target, message, key: `${code}:${target}:${message}` };
}
