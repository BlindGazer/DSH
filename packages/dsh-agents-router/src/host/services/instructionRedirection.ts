import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectSettings } from '../../shared/models/RouterModels.ts';
import { fileIdentity, inside, posixRelative } from './discoveryFs.ts';

interface RedirectSettings {
    redirectRootInstructionFiles: boolean;
    rootInstructionFileNames: readonly string[];
    redirectInstructionDirectories: boolean;
    instructionDirectoryNames: readonly string[];
}

interface InstructionChange {
    action?: string;
    path?: string;
    scope?: string;
    digest?: string;
}

export interface InstructionMessage {
    role?: string;
    source?: { kind?: string; form?: string; baseline?: boolean; baselineIdentity?: string; changes?: InstructionChange[] };
    content?: { type?: string; text?: string }[];
}

export function isRootInstruction(relative: string, names: readonly string[]): boolean {
    return !relative.includes('/') && !relative.includes('\\') && names.some(name => typeof name === 'string' && sameName(name, relative));
}

export function readGuidance(settings: ProjectSettings): string {
    const files = settings.redirectRootInstructionFiles ? settings.rootInstructionFileNames : [];
    const directories = settings.redirectInstructionDirectories
        ? settings.instructionDirectoryNames.filter(name => !sameName(name, 'agents'))
        : [];
    if (!files.length && !directories.length) return '';
    const root = settings.resolverMode === 'absolute' ? settings.instructionsRoot.replaceAll('\\', '/').replace(/\/$/, '') : 'agents';
    return [
        'Local project reads: do not read these originals. Use a separate read instead. Relative paths start at the project root.',
        files.length && `Root files ${JSON.stringify(files)}: use ${root}/<filename>.`,
        directories.length &&
            `Root directories ${JSON.stringify(directories)}: replace the directory name with ${root}/ and keep the path below it.`,
        'Do not retry the original if the replacement is unavailable. Leave write and edit paths unchanged.'
    ]
        .filter(Boolean)
        .join(' ');
}

export function matchInstructionRedirect(paths: readonly string[], settings: RedirectSettings): string | undefined {
    // Сначала проверяем запрошенное имя, затем цель ссылки, если само имя не выбрано.
    for (const relative of paths) {
        const [first, ...rest] = relative.split('/');
        if (!first || sameName(first, 'agents')) continue;
        if (settings.redirectRootInstructionFiles && isRootInstruction(relative, settings.rootInstructionFileNames)) return relative;
        if (
            settings.redirectInstructionDirectories &&
            rest.length &&
            settings.instructionDirectoryNames.some(name => sameName(name, first))
        )
            return rest.join('/');
    }
    return undefined;
}

// Проверяем только одноимённые оригиналы, не перечисляя содержимое исключённых каталогов.
export async function directoryOriginals(projectRoot: string, target: string, settings: RedirectSettings): Promise<string[]> {
    const originals: string[] = [];
    if (!settings.redirectInstructionDirectories) return originals;
    for (const directory of settings.instructionDirectoryNames) {
        if (sameName(directory, 'agents')) continue;
        const base = path.join(projectRoot, directory);
        const source = path.resolve(base, target);
        if (!inside(base, source)) continue;
        try {
            if ((await stat(source, { throwIfNoEntry: false }))?.isFile()) originals.push(source);
        } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'ENOTDIR')) throw error;
        }
    }
    return originals;
}

export async function sharesOriginal(originals: readonly string[], canonical: string, identity: string): Promise<boolean> {
    for (const source of originals) {
        if (identity !== (await fileIdentity(source))) continue;
        // Ссылка из выбранного каталога на саму безопасную замену не создаёт второго файла.
        if (instructionKey(await realpath(source)) !== instructionKey(canonical)) return true;
    }
    return false;
}

// Проверяем путь запроса и цель ссылки. Саму замену читает только отдельный вызов DSH.
export async function readDenial(
    projectRoot: string,
    paths: readonly string[],
    settings: ProjectSettings,
    unavailable = false
): Promise<string | undefined> {
    const requested = paths[0];
    if (!requested || (!settings.redirectRootInstructionFiles && !settings.redirectInstructionDirectories)) return undefined;
    const absolute = settings.resolverMode === 'absolute';
    const root = absolute ? settings.instructionsRoot : path.join(projectRoot, 'agents');
    const original = matchInstructionRedirect(paths, settings);
    // Явный запрос оригинала важнее цели его ссылки. Для прочих псевдонимов проверяем обе формы пути.
    const candidates = matchInstructionRedirect([requested], settings) === undefined ? paths : [requested];
    const destination = candidates.map(candidate => path.resolve(projectRoot, candidate)).find(file => inside(root, file));
    const target = destination ? posixRelative(root, destination) : original;
    if (!target) return undefined;
    if (unavailable) return 'agents-router: instructions-root-unavailable. Do not read the original.';
    try {
        const originals = await directoryOriginals(projectRoot, target, settings);
        if (
            destination &&
            !original &&
            !originals.length &&
            !(settings.redirectRootInstructionFiles && isRootInstruction(target, settings.rootInstructionFileNames))
        )
            return undefined;
        const canonicalRoot = await realpath(root);
        const resolved = await resolveInstructionDestination(root, target);
        if (!absolute && (!inside(projectRoot, canonicalRoot) || !path.relative(projectRoot, canonicalRoot)))
            return 'agents-router: unsafe replacement directory.';
        if (!inside(canonicalRoot, resolved)) return 'agents-router: unsafe replacement outside the instruction directory.';
        if (inside(projectRoot, resolved) && matchInstructionRedirect([posixRelative(projectRoot, resolved)], settings))
            return 'agents-router: unsafe replacement resolves to an isolated original.';
        const identity = await fileIdentity(resolved);
        if (await sharesOriginal(originals, resolved, identity)) return 'agents-router: replacement is the protected original.';
        if (settings.redirectRootInstructionFiles) {
            for (const name of settings.rootInstructionFileNames) {
                const source = path.join(projectRoot, name);
                if ((await stat(source, { throwIfNoEntry: false }))?.isFile() && identity === (await fileIdentity(source)))
                    return 'agents-router: replacement is the protected original.';
            }
        }
    } catch (error) {
        const reason = error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unsafe or unavailable';
        return `agents-router: replacement is ${reason}. Do not read the original.`;
    }
    if (destination) return undefined;
    if (absolute) return `agents-router: original read denied. Use a separate read of ${JSON.stringify(path.join(root, target))}.`;
    return `agents-router: original read denied. Use a separate read of ${JSON.stringify(`agents/${target}`)} from the project root.`;
}

// RC1 указывает пути проекта относительно корня, а домашние файлы отдельно.
function projectPath(change: InstructionChange, base: string): string | undefined {
    if (typeof change?.path !== 'string') return undefined;
    const value = change.path.replaceAll('\\', '/');
    if (!value || value.startsWith('~/') || value.startsWith('$DSH_HOME/') || path.win32.isAbsolute(value) || value.includes('\0')) return;
    const relative = path.posix.normalize(value);
    if (relative === '..' || relative.startsWith('../')) return;
    const absolute = path.resolve(base, relative);
    return inside(base, absolute) ? absolute : undefined;
}

// RC1 считает пути от корня репозитория, который может находиться выше каталога сессии.
export function instructionBase(messages: readonly InstructionMessage[], cwd: string): string {
    const identity = messages.findLast(m => m.source?.kind === 'agent-instructions' && m.source.baseline)?.source?.baselineIdentity;
    if (typeof identity === 'string') {
        try {
            const parsed: { projectRoot?: string } | null = JSON.parse(identity);
            if (typeof parsed?.projectRoot === 'string' && /^(?:\.\.(?:[\\/]|$))*$/.test(parsed.projectRoot))
                return path.resolve(cwd, parsed.projectRoot);
        } catch {
            /* У старой сессии может не быть читаемой метки RC1. */
        }
    }
    return cwd;
}

export async function filterInstructionMessages(
    messages: readonly InstructionMessage[],
    projectRoot: string,
    settings: RedirectSettings,
    base = projectRoot
): Promise<readonly InstructionMessage[]> {
    if (!settings.redirectRootInstructionFiles && !settings.redirectInstructionDirectories) return messages;
    const excluded = new Set<InstructionChange>();
    for (const { source } of messages) {
        if (source?.kind !== 'agent-instructions' || !Array.isArray(source.changes)) continue;
        for (const change of source.changes) {
            const original = projectPath(change, base);
            if (!original) continue;
            const canonical = await realpath(original).catch(() => undefined);
            const paths = [original, canonical].flatMap(file =>
                file && inside(projectRoot, file) ? [posixRelative(projectRoot, file)] : []
            );
            if (matchInstructionRedirect(paths, settings)) excluded.add(change);
        }
    }
    if (!excluded.size) return messages;
    return messages.flatMap(message => {
        const source = message.source;
        if (source?.kind !== 'agent-instructions' || !source.changes?.some(change => excluded.has(change))) return [message];
        const changes = source.changes.filter(change => !excluded.has(change));
        const blocks = changes.length && instructionSections(message);
        if (!blocks) return [];
        const content = blocks.flatMap(({ block, intro, closing, sections }) => {
            const kept = sections.filter(({ change }) => !excluded.has(change));
            return kept.length ? [{ ...block, text: intro + kept.map(item => item.section).join('\n\n') + closing }] : [];
        });
        return content.length ? [{ ...message, content, source: { ...source, changes } }] : [];
    });
}

function instructionSections(message: InstructionMessage, localAlias?: string) {
    const source = message.source;
    if (!Array.isArray(source?.changes) || !Array.isArray(message.content)) return;

    // RC1 может объединить основной снимок и обновления в одном сообщении. Не доверяем заголовкам внутри инструкций.
    const content = [];
    let cursor = 0;
    // При замене базового набора RC1 перечисляет снятые пути только в метаданных перед первой секцией.
    if (source.baseline === true) {
        while (source.changes[cursor]?.action === 'remove') cursor++;
    }
    for (const block of message.content) {
        if (block?.type !== 'text' || typeof block.text !== 'string') return;
        const text: string = block.text;
        const headings = [
            ...text.matchAll(/^(Instructions from|Additional instructions from|Updated instructions from|Instructions removed): (.+)\n\n/gm)
        ];
        const first = headings[0];
        if (!first) return;
        const closing = text.endsWith('\n</system-reminder>') ? '\n</system-reminder>' : '';
        const sections = [];
        for (const [index, heading] of headings.entries()) {
            const change = source.changes[cursor++];
            if (!change || !matchesHeading(change, heading[1], heading[2])) return;
            const next = headings[index + 1];
            const end = next ? next.index - 2 : text.length - closing.length;
            if (next && text.slice(end, next.index) !== '\n\n') return;
            const section = text.slice(heading.index, end);
            const start = heading[1] === 'Instructions from' ? heading[0].length : section.indexOf('\n\n', heading[0].length) + 2;
            const local =
                heading[2] === change.path || (localAlias && heading[2] === `${change.path} on host ${JSON.stringify(localAlias)}`);
            sections.push({ change, section, body: start > 1 && local ? section.slice(start) : undefined });
        }
        content.push({ block, intro: text.slice(0, first.index), closing, sections });
    }
    return cursor === source.changes.length ? content : undefined;
}

// Сверяем именно выданную секцию: digest RC1 сохраняет версию полного файла даже при усечении текста.
export function nativeRuleVersions(
    projectRoot: string,
    messages: readonly InstructionMessage[],
    cwd: string,
    localAlias?: string
): Map<string, string> {
    let base = projectRoot;
    const active = new Map<string, { file: string; hash: string }>();
    for (const message of messages) {
        const source = message.source;
        if (
            message.role !== 'user' ||
            source?.kind !== 'agent-instructions' ||
            source.form !== 'instructions' ||
            !Array.isArray(source.changes)
        )
            continue;
        if (source.baseline) base = instructionBase([message], cwd);
        const bodies = new Map(
            instructionSections(message, localAlias)?.flatMap(block => block.sections.map(({ change, body }) => [change, body] as const))
        );
        for (const change of source.changes) {
            const file = projectPath(change, base);
            if (!file) continue;
            const key = change.scope ?? file;
            active.delete(key);
            const body = bodies.get(change);
            if (change.action === 'remove' || !body) continue;
            const text = body.replaceAll('<\\/system-reminder>', '</system-reminder>');
            if (change.digest && createHash('sha1').update(text).digest('hex') !== change.digest) continue;
            active.set(key, { file, hash: createHash('sha256').update(text).digest('hex') });
        }
    }
    // Текущая цель ссылки не доказывает, куда она вела в момент записи истории.
    const versions = new Map<string, string>();
    for (const { file, hash } of active.values()) if (inside(projectRoot, file)) versions.set(instructionKey(file), hash);
    return versions;
}

export async function resolveInstructionDestination(destinationRoot: string, relativeTarget: string): Promise<string> {
    if (typeof relativeTarget !== 'string' || !relativeTarget || path.isAbsolute(relativeTarget) || path.win32.isAbsolute(relativeTarget)) {
        throw new Error('redirect destination is not a safe project-relative path');
    }
    const segments = relativeTarget.split('/');
    if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes('\\') || segment.includes('\0'))) {
        throw new Error('redirect destination is not a safe project-relative path');
    }
    const lexicalTarget = path.resolve(destinationRoot, ...segments);
    if (!inside(destinationRoot, lexicalTarget) || lexicalTarget === destinationRoot) {
        throw new Error('redirect destination escapes the instruction root');
    }
    const canonicalTarget = await realpath(lexicalTarget);
    if (!(await stat(canonicalTarget)).isFile()) throw new Error('redirect destination is not a file');
    return canonicalTarget;
}

function matchesHeading(change: InstructionChange, prefix?: string, label?: string): boolean {
    if (!label || !change.path) return false;
    if (label !== change.path) {
        if (!label.startsWith(`${change.path} on host `) || !/^ on host "(?:[^"\\]|\\.)*"$/.test(label.slice(change.path.length)))
            return false;
    }
    if (change.action === 'set') return prefix === 'Instructions from' || prefix === 'Additional instructions from';
    if (change.action === 'replace') return prefix === 'Updated instructions from';
    return change.action === 'remove' && prefix === 'Instructions removed';
}

// RC1 сохраняет имя из списка кандидатов, а Router получает регистр имени из каталога.
export function instructionKey(value: string): string {
    return path.sep === '\\' ? value.toLowerCase() : value;
}

function sameName(left: string, right: string): boolean {
    return instructionKey(left) === instructionKey(right);
}
