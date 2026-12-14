import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { parsePatch } from '@deepseek-ai/dsh-fs-patch';
import { isRecord } from '../../shared/utils/validation.ts';
import type { RouterAgent } from './sessionController.ts';

const FILE_TOOLS = new Set(['read', 'read_image', 'write', 'edit', 'str_replace_editor', 'apply_patch']);
const SEARCH_TOOLS = new Set(['glob', 'grep']);

interface SessionContent {
    type: string;
    id?: string;
    name?: string;
    arguments?: string | Record<string, string | undefined>;
}

interface ToolCall extends SessionContent {
    id: string;
    name: string;
}

interface ExecutionHost {
    readonly id: string;
    readonly cwd?: string;
}

interface ToolEntry {
    readonly name: string;
    readonly origin?: ToolEntry;
    readonly host?: 'bound' | 'explicit' | 'independent';
    resolveHost?(args: object, input: PreflightExec): ExecutionHost | undefined;
}

export interface PreflightExec {
    readonly agent?: RouterAgent;
    readonly parent?: { readonly token: symbol; readonly host: ExecutionHost | undefined };
    readonly host?: ExecutionHost;
    readonly definition?: ToolEntry;
    readonly toolStep?: { readonly declarations: readonly ToolEntry[] };
    readonly signal: AbortSignal;
    readonly callId: string;
    readonly rootCallId?: string;
    readonly name: string;
    readonly arguments: Readonly<Record<string, string | undefined>>;
}

interface FileOperation {
    paths?: string[];
    error?: string;
}

interface FileCall {
    callId: string;
    name: string;
    paths: string[];
    host?: ExecutionHost;
}

interface FileBatch {
    calls: FileCall[];
    error?: string;
}

// При выборе машины через префикс имя меняется, но RC1 сохраняет исходное определение.
export function fileToolName(name: string, entry?: ToolEntry): string {
    return entry?.origin ? fileToolName(entry.origin.name, entry.origin) : name;
}

export function isFileTool(name: string): boolean {
    return FILE_TOOLS.has(name);
}

export function isSearchTool(name: string): boolean {
    return SEARCH_TOOLS.has(name);
}

/** Validate one known file call before any sibling in the same assistant batch runs. */
export function extractFileOperation(name: string, args: Record<string, string | undefined> | undefined): FileOperation {
    if (!FILE_TOOLS.has(name)) return { paths: [] };
    if (args === undefined || !isRecord(args)) return { error: `${name} arguments must be an object` };
    if (name === 'apply_patch') {
        if (typeof args.input !== 'string') return { error: 'apply_patch requires a string input' };
        try {
            const paths = parsePatch(args.input).flatMap(op =>
                op.kind === 'update' && op.moveTo !== undefined ? [op.path, op.moveTo] : [op.path]
            );
            if (!paths.length || paths.some(value => !value.trim() || value.includes('\0'))) return { error: 'invalid apply_patch target' };
            return { paths };
        } catch {
            return { error: 'invalid apply_patch syntax' };
        }
    }
    let field = 'file_path';
    if (name === 'str_replace_editor') {
        field = 'path';
        if (typeof args.command !== 'string' || args.command.length === 0) return { error: 'str_replace_editor requires a command' };
    }
    const filePath = args[field];
    if (typeof filePath !== 'string' || filePath.trim() === '' || filePath.includes('\0'))
        return { error: `${name} requires a non-empty ${field}` };
    return { paths: [filePath] };
}

/** Вложенный вызов уже привязан к машине родителя, остальные вызовы программы заранее неизвестны. */
export function fileBatch(agent: RouterAgent, exec: PreflightExec, lookup?: (name: string) => ToolEntry | undefined): FileBatch {
    const current = {
        callId: exec.callId,
        name: fileToolName(exec.name, exec.definition),
        paths: [],
        ...(exec.host && { host: exec.host })
    };
    if (exec.parent !== undefined) {
        const operation = extractFileOperation(current.name, exec.arguments);
        return { calls: [{ ...current, paths: operation.paths ?? [] }], ...(operation.error && { error: operation.error }) };
    }
    let messages: ReturnType<RouterAgent['session']['deriveMessages']>;
    try {
        messages = agent.session.deriveMessages();
    } catch {
        return { error: 'cannot read the assistant tool-call batch', calls: [current] };
    }
    let batch: ToolCall[] | undefined;
    let error: string | undefined;
    for (let i = messages.length - 1; i >= 0 && !batch; i--) {
        const message = messages[i];
        if (message?.role !== 'assistant' || !Array.isArray(message.content)) continue;
        if (message.content.some((block: SessionContent) => block.type === 'tool-call' && block.id === exec.callId))
            batch = message.content.filter((block: SessionContent): block is ToolCall => {
                if (block.type !== 'tool-call') return false;
                if (typeof block.id === 'string' && block.id && typeof block.name === 'string' && block.name) return true;
                error = 'invalid tool call identity';
                return false;
            });
    }
    if (!batch) return { error: 'the assistant tool-call batch is unavailable for safe preflight', calls: [current] };
    const calls: FileCall[] = [];
    const entries = exec.toolStep?.declarations;
    let transition: string | undefined;
    for (const block of batch) {
        const self = block.id === exec.callId;
        let entry: ToolEntry | undefined;
        try {
            entry = self ? exec.definition : entries ? entries.find(item => item.name === block.name) : lookup?.(block.name);
        } catch {
            error ??= `cannot identify tool ${block.name}`;
        }
        const name = fileToolName(block.name, entry);
        if (calls.length && ['change_host', 'enter_worktree', 'exit_worktree'].includes(name)) transition = name;
        if (!isFileTool(name)) continue;
        if (transition) error ??= `run ${transition} separately from file calls`;
        if (self && block.name !== exec.name) error ??= 'file call identity mismatch';
        if (calls.some(call => call.callId === block.id)) error ??= 'duplicate file call identity';
        let args: PreflightExec['arguments'] | undefined;
        try {
            args = self ? exec.arguments : typeof block.arguments === 'string' ? JSON.parse(block.arguments) : block.arguments;
        } catch {
            error ??= `${name} arguments are not valid JSON`;
        }
        const operation = extractFileOperation(name, args);
        error ??= operation.error;
        let host = self ? exec.host : undefined;
        if (!self && !error && args) {
            if (!entry) error = `cannot determine the execution host for ${block.name}`;
            else if (entry.host !== 'independent' && entry.host !== 'explicit') {
                try {
                    host = entry.resolveHost?.(args, {
                        agent,
                        signal: exec.signal,
                        callId: block.id,
                        rootCallId: block.id,
                        name: block.name,
                        arguments: args,
                        ...(exec.toolStep && { toolStep: exec.toolStep })
                    });
                } catch {
                    error = `cannot determine the execution host for ${block.name}`;
                }
            }
        }
        calls.push({ callId: block.id, name, paths: operation.paths ?? [], ...(host && { host }) });
    }
    if (!calls.some(call => call.callId === exec.callId))
        return { error: 'the current file call is not present in the assistant tool-call batch', calls: [current] };
    return { calls, ...(error ? { error } : {}) };
}

/** Resolve aliases against the current Session directory and return project-relative forms. */
export async function projectPaths(projectRoot: string, workingDirectory: string, rawPath: string): Promise<string[]> {
    if (typeof rawPath !== 'string' || rawPath.trim() === '') return [];
    let lexical: string;
    try {
        lexical = path.resolve(workingDirectory, rawPath);
    } catch {
        return [];
    }
    const paths = new Set<string>();
    const lexicalRelative = relativeInside(projectRoot, lexical);
    if (lexicalRelative !== undefined) paths.add(lexicalRelative);
    try {
        const canonical = await realpath(lexical);
        const canonicalRelative = relativeInside(projectRoot, canonical);
        if (canonicalRelative !== undefined) paths.add(canonicalRelative);
    } catch (error) {
        if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'))) throw error;
        let ancestor = lexical;
        const tail: string[] = [];
        while (true) {
            const parent = path.dirname(ancestor);
            if (parent === ancestor) break;
            tail.unshift(path.basename(ancestor));
            ancestor = parent;
            try {
                const canonicalParent = await realpath(ancestor);
                const canonicalCandidate = path.resolve(canonicalParent, ...tail);
                const canonicalRelative = relativeInside(projectRoot, canonicalCandidate);
                if (canonicalRelative !== undefined) paths.add(canonicalRelative);
                break;
            } catch (parentError) {
                if (
                    !(
                        parentError instanceof Error &&
                        'code' in parentError &&
                        (parentError.code === 'ENOENT' || parentError.code === 'ENOTDIR')
                    )
                )
                    throw parentError;
            }
        }
    }
    return [...paths];
}

export function relativeInside(root: string, target: string): string | undefined {
    const rel = path.relative(root, target);
    if (rel === '' || rel === '.') return '.';
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return undefined;
    return rel.split(path.sep).join('/');
}
