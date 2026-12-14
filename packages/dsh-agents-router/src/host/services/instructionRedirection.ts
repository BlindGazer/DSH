import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { inside, posixRelative } from './discoveryFs.ts';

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

export function readGuidance(settings: RedirectSettings): string {
    const files = settings.redirectRootInstructionFiles ? settings.rootInstructionFileNames : [];
    const directories = settings.redirectInstructionDirectories
        ? settings.instructionDirectoryNames.filter(name => !sameName(name, 'agents'))
        : [];
    if (!files.length && !directories.length) return '';
    return [
        'Local project reads: do not read these originals. Use a separate read from the project root instead.',
        files.length && `Root files ${JSON.stringify(files)}: use agents/<filename>.`,
        directories.length &&
            `Root directories ${JSON.stringify(directories)}: replace the directory name with agents/ and keep the path below it.`,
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

// Указанный и фактический пути проверяем вместе: ссылка не должна ни скрыть оригинал, ни вывести замену из agents/.
export async function readDenial(projectRoot: string, paths: readonly string[], settings: RedirectSettings): Promise<string | undefined> {
    const requested = paths[0];
    if (!requested || (!settings.redirectRootInstructionFiles && !settings.redirectInstructionDirectories)) return undefined;
    const [first, ...rest] = requested.split('/');
    const destination = sameName(first ?? '', 'agents');
    const original = matchInstructionRedirect(paths, settings);
    const target = destination ? rest.join('/') : original;
    if (!target) return undefined;
    try {
        if (
            destination &&
            !original &&
            !(settings.redirectRootInstructionFiles && isRootInstruction(target, settings.rootInstructionFileNames))
        ) {
            // Ссылка из agents/ может быть обычным файлом, а не заменой из выбранного каталога.
            if (!settings.redirectInstructionDirectories || paths[1] === requested) return undefined;
            let mapped = false;
            for (const directory of settings.instructionDirectoryNames) {
                if (sameName(directory, 'agents')) continue;
                const source = path.join(projectRoot, directory, target);
                if (!inside(projectRoot, source)) continue;
                try {
                    if (!(await stat(source, { throwIfNoEntry: false }))?.isFile()) continue;
                    mapped = true;
                    break;
                } catch (error) {
                    if (!(error instanceof Error && 'code' in error && error.code === 'ENOTDIR')) throw error;
                }
            }
            if (!mapped) return undefined;
        }
        const resolved = await resolveInstructionDestination(projectRoot, target);
        const canonical = path.relative(projectRoot, resolved).split(path.sep).join('/');
        if (matchInstructionRedirect([canonical], settings)) return 'agents-router: unsafe replacement resolves to an isolated original.';
    } catch (error) {
        const reason = error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unsafe or unavailable';
        return `agents-router: replacement is ${reason}. Do not read the original.`;
    }
    if (destination) return undefined;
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

export async function resolveInstructionDestination(projectRoot: string, relativeTarget: string): Promise<string> {
    if (typeof relativeTarget !== 'string' || !relativeTarget || path.isAbsolute(relativeTarget) || path.win32.isAbsolute(relativeTarget)) {
        throw new Error('redirect destination is not a safe project-relative path');
    }
    const segments = relativeTarget.split('/');
    if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes('\\') || segment.includes('\0'))) {
        throw new Error('redirect destination is not a safe project-relative path');
    }
    const canonicalProject = await realpath(projectRoot);
    const lexicalAgents = path.resolve(canonicalProject, 'agents');
    const canonicalAgents = await realpath(lexicalAgents);
    if (!inside(canonicalProject, canonicalAgents) || !path.relative(canonicalProject, canonicalAgents))
        throw new Error('unsafe agents directory');
    const lexicalTarget = path.resolve(lexicalAgents, ...segments);
    if (!inside(lexicalAgents, lexicalTarget) || lexicalTarget === lexicalAgents) throw new Error('redirect destination escapes agents');
    const canonicalTarget = await realpath(lexicalTarget);
    if (!inside(canonicalAgents, canonicalTarget)) throw new Error('redirect destination resolves outside agents');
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
