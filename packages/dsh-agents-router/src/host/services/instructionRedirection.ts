import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { inside } from './discoveryFs.ts';

interface RedirectSettings {
    redirectRootInstructionFiles: boolean;
    rootInstructionFileNames: readonly string[];
    redirectInstructionDirectories: boolean;
    instructionDirectoryNames: readonly string[];
}

interface InstructionChange {
    action?: string;
    path?: string;
}

interface InstructionMessage {
    source?: { kind?: string; baseline?: boolean; changes?: InstructionChange[] };
    content?: { type?: string; text?: string }[];
}

export function isRootInstruction(relative: string, names: readonly string[]): boolean {
    return !relative.includes('/') && !relative.includes('\\') && names.some(name => typeof name === 'string' && sameName(name, relative));
}

export function matchInstructionRedirect(paths: readonly string[], settings: RedirectSettings): string | undefined {
    const segments = paths.map(value => value.split('/'));
    if (segments.some(([first]) => sameName(first ?? '', 'agents'))) return undefined;

    if (settings.redirectRootInstructionFiles) {
        for (const parts of segments) {
            if (parts.length === 1 && settings.rootInstructionFileNames.some(name => sameName(name, parts[0] ?? ''))) return parts[0];
        }
    }
    if (settings.redirectInstructionDirectories) {
        for (const parts of segments) {
            if (parts.length > 1 && settings.instructionDirectoryNames.some(name => sameName(name, parts[0] ?? '')))
                return parts.slice(1).join('/');
        }
    }
    return undefined;
}

export function filterRootInstructionMessages(
    messages: readonly InstructionMessage[],
    rootInstructionFileNames: readonly string[]
): readonly InstructionMessage[] {
    if (!Array.isArray(messages) || !Array.isArray(rootInstructionFileNames) || !rootInstructionFileNames.length) return messages;
    const isolated = (change: InstructionChange) =>
        typeof change?.path === 'string' && isRootInstruction(change.path, rootInstructionFileNames);
    let changed = false;
    const filtered = messages.flatMap(message => {
        const source = message?.source;
        if (source?.kind !== 'agent-instructions' || !Array.isArray(source.changes)) return [message];
        if (!source.changes.some(isolated)) return [message];
        changed = true;
        const changes = source.changes.filter((change: InstructionChange) => !isolated(change));
        if (!changes.length || !Array.isArray(message.content)) return [];

        // RC1 может объединить основной снимок и обновления в одном сообщении. Не доверяем заголовкам внутри инструкций.
        const content = [];
        let cursor = 0;
        // При замене базового набора RC1 перечисляет снятые пути только в метаданных перед первой секцией.
        if (source.baseline === true) {
            while (source.changes[cursor]?.action === 'remove') cursor++;
        }
        for (const block of message.content) {
            if (block?.type !== 'text' || typeof block.text !== 'string') return [];
            const text: string = block.text;
            const headings = [
                ...text.matchAll(
                    /^(Instructions from|Additional instructions from|Updated instructions from|Instructions removed): (.+)\n\n/gm
                )
            ];
            const first = headings[0];
            if (!first) return [];
            const closing = text.endsWith('\n</system-reminder>') ? '\n</system-reminder>' : '';
            const kept: string[] = [];
            for (const [index, heading] of headings.entries()) {
                const change = source.changes[cursor++];
                if (!change || !matchesHeading(change, heading[1], heading[2])) return [];
                const next = headings[index + 1];
                const end = next ? next.index - 2 : text.length - closing.length;
                if (next && text.slice(end, next.index) !== '\n\n') return [];
                if (!isolated(change)) kept.push(text.slice(heading.index, end));
            }
            if (kept.length) content.push({ ...block, text: text.slice(0, first.index) + kept.join('\n\n') + closing });
        }
        if (cursor !== source.changes.length) return [];
        return [{ ...message, content, source: { ...source, changes } }];
    });
    return changed ? filtered : messages;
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
    if (!inside(canonicalProject, canonicalAgents)) throw new Error('agents directory resolves outside the project');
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

function sameName(left: string, right: string): boolean {
    return (globalThis as { process?: { platform?: string } }).process?.platform === 'win32'
        ? left.toLowerCase() === right.toLowerCase()
        : left === right;
}
