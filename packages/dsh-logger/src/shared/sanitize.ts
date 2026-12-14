import type { JsonValue } from '@kalex/dsh-logger-core';
import { protectedKey, sanitizeText } from './redaction.ts';

export function serializeJson(value: RuntimeValue, rules: SanitizerRules = {}): string {
    return JSON.stringify(sanitizeValue(value, rules));
}

export type RuntimeFunction = (...args: never[]) => never;
export type RuntimeValue =
    | JsonValue
    | undefined
    | bigint
    | RuntimeFunction
    | symbol
    | Error
    | RuntimeValue[]
    | { readonly [key: string]: RuntimeValue };
export interface SanitizerRules {
    readonly keys?: readonly string[] | undefined;
    readonly paths?: readonly string[] | undefined;
}

const MAX_DEPTH = 8;
const MAX_STRING = 4096;

export function sanitizeValue(value: RuntimeValue, rules: SanitizerRules = {}): JsonValue {
    const keys = rules.keys?.map(key => key.toLowerCase().trim()).filter(Boolean);
    const paths = new Set(rules.paths);
    const ancestors = new WeakSet<object>();

    function visit(item: RuntimeValue, depth: number, path: string): JsonValue | undefined {
        if (depth > MAX_DEPTH) return '[Truncated]';
        if (item === undefined || typeof item === 'function' || typeof item === 'symbol') return undefined;
        if (item === null || typeof item === 'boolean') return item;
        if (typeof item === 'bigint') return '[BigInt]';
        if (typeof item === 'number') return Number.isFinite(item) ? item || 0 : null;
        if (typeof item === 'string') {
            const text = sanitizeText(item);
            return text.length <= MAX_STRING
                ? text
                : Array.from(text.slice(0, MAX_STRING * 2))
                      .slice(0, MAX_STRING)
                      .join('');
        }
        if (ancestors.has(item)) return '[Circular]';
        ancestors.add(item);
        try {
            if (Array.isArray(item)) {
                const result: JsonValue[] = [];
                for (const [index, entry] of item.entries()) {
                    const childPath = path ? `${path}.${index}` : String(index);
                    if (paths.has(childPath)) continue;
                    const child = visit(entry, depth + 1, childPath);
                    if (child !== undefined) result.push(child);
                }
                return result;
            }
            // У Error нужные поля неперечисляемые, остальные могут содержать запрос целиком.
            const names =
                item instanceof Error
                    ? ['name', 'message', 'code', 'stack', 'cause', ...(item instanceof AggregateError ? ['errors'] : [])]
                    : Object.keys(item).toSorted();
            const oauth =
                /(?:^|\.)(?:oauth|callback|login)(?:params|query|body)?$/i.test(path) ||
                names.some(key => /^(?:code[_-]?verifier|grant[_-]?type|redirect[_-]?uri)$/i.test(key));
            const result: Record<string, JsonValue> = {};
            for (const key of names) {
                const childPath = path ? `${path}.${key}` : key;
                if (protectedKey(key, oauth) || keys?.some(part => key.toLowerCase().includes(part)) || paths.has(childPath)) continue;
                try {
                    let entry = (item as Record<string, RuntimeValue>)[key];
                    // Убираем повтор сообщения до очистки стека, не теряя кадры после многострочных данных.
                    if (
                        item instanceof Error &&
                        key === 'stack' &&
                        typeof entry === 'string' &&
                        item.message.includes('Received arguments:')
                    ) {
                        entry = entry.replace(item.message, '[Redacted]');
                    }
                    const child = visit(entry, depth + 1, childPath);
                    if (child !== undefined) result[key] = child;
                } catch {
                    // Ошибка геттера cause или stack не должна скрывать основное сообщение.
                    result[key] = '[Unavailable]';
                }
            }
            return result;
        } finally {
            ancestors.delete(item);
        }
    }
    return visit(value, 0, '') ?? null;
}
