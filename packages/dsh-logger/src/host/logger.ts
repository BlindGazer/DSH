import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type DshLogger, type DshLogRecord, type JsonValue, type LogLevel, type LogSource, NOOP_LOGGER } from '@kalex/dsh-logger-core';
import { DEFAULT_LEVEL, DEFAULT_MAX_FILE_BYTES, type LoggerConfig, type LoggerPolicy } from '../shared/index.ts';
import { sanitizeText } from '../shared/redaction.ts';
import { sanitizeValue } from '../shared/sanitize.ts';

const LOCK_TIMEOUT_MS = 5_000;
const STALE_LOCK_MS = 30_000;

interface LogEnvelope extends Pick<DshLogRecord, 'event' | 'phase' | 'operation' | 'data'> {
    readonly timestamp: string;
    readonly level: LogLevel;
    readonly packageName: string;
    readonly source: LogSource;
}

export interface LoggerRuntimeOptions {
    readonly packageName: string;
    readonly source: LogSource;
    readonly config?: LoggerConfig;
    readonly directory?: string;
}

export function createLogger(options: LoggerRuntimeOptions): DshLogger {
    const config = options.config;
    const policy = config?.plugins?.[options.packageName];
    if (!config?.enabled || policy?.enabled === false) return NOOP_LOGGER;
    const maxBytes = policy?.maxFileBytes ?? config.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    const level = policy?.level ?? config.level ?? DEFAULT_LEVEL;
    const directory = options.directory ?? config.path;
    if (!directory) return NOOP_LOGGER;
    try {
        mkdirSync(directory, { recursive: true });
    } catch {
        return NOOP_LOGGER;
    }
    const file = join(directory, `${options.packageName.replaceAll('/', '-')}.jsonl`);
    return {
        record(record: DshLogRecord): void {
            try {
                if (!isLevelAllowed(record.level ?? DEFAULT_LEVEL, level) || !record.event) return;
                const diagnostic = options.source === 'host' ? record.diagnostic : undefined;
                const data = record.data;
                const payload = diagnostic
                    ? {
                          ...(data === undefined
                              ? {}
                              : data !== null && typeof data === 'object' && !Array.isArray(data)
                                ? data
                                : { value: data }),
                          message: diagnostic.message,
                          ...(diagnostic.error ? { error: diagnostic.error } : {})
                      }
                    : data;
                const envelope: LogEnvelope = {
                    timestamp: new Date().toISOString(),
                    event: sanitizeText(record.event),
                    level: record.level ?? DEFAULT_LEVEL,
                    packageName: options.packageName,
                    source: options.source,
                    ...(record.phase ? { phase: sanitizeText(record.phase) } : {}),
                    ...(record.operation ? { operation: sanitizeText(record.operation) } : {}),
                    ...(payload !== undefined ? { data: sanitizeValue(payload, mergeRules(config, policy)) } : {})
                };
                const line = `${JSON.stringify(envelope)}\n`;
                const output = Buffer.byteLength(line) <= maxBytes ? line : truncateEnvelope(envelope, maxBytes);
                if (output !== undefined) appendLine(file, output, maxBytes);
            } catch {
                return;
            }
        }
    };
}

const marker = '[Truncated]';

function truncateEnvelope(envelope: LogEnvelope, maxBytes: number): string | undefined {
    const data = envelope.data;
    if (data === undefined) return undefined;
    const lineFor = (value: JsonValue) => `${JSON.stringify({ ...envelope, data: value })}\n`;
    const fallback = lineFor(marker);
    if (Buffer.byteLength(fallback) > maxBytes) return undefined;
    const marked = (value: JsonValue) => {
        if (Array.isArray(value)) return lineFor([...value, marker]);
        if (value !== null && typeof value === 'object') return lineFor({ ...value, _truncated: marker });
        return fallback;
    };

    // Один проход на группу полей, включая вложенные ошибки внутри массивов.
    const render = (limit: number, priority: number, keepCauses = false) => {
        let remaining = limit;
        function visit(value: JsonValue, key: string, topLevel = false): JsonValue | undefined {
            if (key === 'stack' || (!keepCauses && key === 'cause')) return undefined;
            if (Array.isArray(value) && value.length) {
                const items = value.map(item => visit(item, '')).filter(item => item !== undefined);
                return items.length ? items : undefined;
            }
            if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
                const entries = Object.entries(value);
                if (entries.length) {
                    const fields: Record<string, JsonValue> = {};
                    for (const [name, child] of entries) {
                        const kept = visit(child, name, value === data);
                        if (kept !== undefined) fields[name] = kept;
                    }
                    return Object.keys(fields).length ? fields : undefined;
                }
            }
            const rank = /^(?:code|errorCode|failureCode|providerCode)$/i.test(key)
                ? 3
                : /^(?:message|errorMessage|failureMessage|providerMessage)$/i.test(key)
                  ? topLevel
                      ? 2
                      : 1
                  : 0;
            if (rank !== priority) return rank > priority ? value : undefined;
            if (remaining <= 0) return undefined;
            if (typeof value !== 'string') {
                remaining -= 1;
                return value;
            }
            const chars = Array.from(value);
            const count = remaining;
            remaining -= chars.length + 1;
            return chars.length <= count ? value : chars.slice(0, count).join('');
        }
        if (typeof data === 'string') return lineFor(Array.from(data).slice(0, limit).join('') + marker);
        return marked(visit(data, '') ?? null);
    };
    if (typeof data === 'object' && data !== null) {
        for (const keepCauses of [true, false]) {
            const line = render(0, -1, keepCauses);
            if (Buffer.byteLength(line) <= maxBytes) return line;
        }
    }
    // Бинарный поиск вместо сериализации после каждого удаления.
    for (const priority of [0, 1, 2, 3]) {
        let best = render(0, priority);
        if (Buffer.byteLength(best) > maxBytes) continue;
        let low = 0;
        let high = maxBytes;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            const line = render(middle, priority);
            if (Buffer.byteLength(line) <= maxBytes) {
                best = line;
                low = middle;
            } else high = middle - 1;
        }
        return best;
    }
    return fallback;
}

function appendLine(file: string, line: string, maxBytes: number): void {
    const lockPath = join(dirname(file), '.dsh-logger.lock');
    const lock = acquireLock(lockPath);
    if (lock === undefined) return;
    try {
        recoverTemp(file);
        const prior = existsSync(file) ? readFileSync(file, 'utf8') : '';
        const lines = prior.split('\n').filter(Boolean);
        lines.push(line.trimEnd());
        let output = `${lines.join('\n')}\n`;
        while (Buffer.byteLength(output) > maxBytes && lines.length > 1) {
            lines.shift();
            output = `${lines.join('\n')}\n`;
        }
        if (Buffer.byteLength(output) > maxBytes) return;
        const temporary = `${file}.tmp`;
        let temporaryHandle: number | undefined;
        try {
            temporaryHandle = openSync(temporary, 'w');
            writeSync(temporaryHandle, output, undefined, 'utf8');
            fsyncSync(temporaryHandle);
        } finally {
            if (temporaryHandle !== undefined) closeSync(temporaryHandle);
        }
        renameSync(temporary, file);
    } finally {
        try {
            closeSync(lock);
        } finally {
            try {
                unlinkSync(lockPath);
            } catch {
                /* lock already stale or recovered by another writer */
            }
        }
    }
}

function acquireLock(path: string): number | undefined {
    const started = Date.now();
    while (Date.now() - started < LOCK_TIMEOUT_MS) {
        try {
            const handle = openSync(path, 'wx');
            try {
                writeSync(handle, `${process.pid}\n`, undefined, 'utf8');
            } catch (error) {
                closeSync(handle);
                throw error;
            }
            return handle;
        } catch {
            if (existsSync(path)) {
                try {
                    const age = Date.now() - statSync(path).mtimeMs;
                    if (age > STALE_LOCK_MS && !isLockOwnerAlive(path)) unlinkSync(path);
                } catch {
                    /* retry until timeout */
                }
            }
        }
    }
    return undefined;
}

function isLockOwnerAlive(path: string): boolean {
    try {
        const owner = Number(readFileSync(path, 'utf8').trim());
        if (!Number.isInteger(owner) || owner <= 0) return false;
        process.kill(owner, 0);
        return true;
    } catch {
        return false;
    }
}

function recoverTemp(file: string): void {
    const temporary = `${file}.tmp`;
    if (!existsSync(temporary)) return;
    try {
        const temporaryText = readFileSync(temporary, 'utf8');
        for (const line of temporaryText.split('\n').filter(Boolean)) JSON.parse(line);
        if (!existsSync(file) || statSync(temporary).mtimeMs >= statSync(file).mtimeMs) {
            renameSync(temporary, file);
            return;
        }
    } catch {
        /* invalid or incomplete temporary file */
    }
    try {
        unlinkSync(temporary);
    } catch {
        /* another recovery already removed it */
    }
}

function isLevelAllowed(value: string, threshold: string): boolean {
    const order = ['debug', 'info', 'warn', 'error'];
    return order.indexOf(value) >= order.indexOf(threshold);
}

function mergeRules(
    config: LoggerConfig | undefined,
    policy: LoggerPolicy | undefined
): { readonly keys?: readonly string[]; readonly paths?: readonly string[] } {
    return {
        keys: [...new Set([...(config?.sanitizer?.keys ?? []), ...(policy?.sanitizer?.keys ?? [])])],
        paths: [...new Set([...(config?.sanitizer?.paths ?? []), ...(policy?.sanitizer?.paths ?? [])])]
    };
}
