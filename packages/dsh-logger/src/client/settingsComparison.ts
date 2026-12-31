import type { LoggerConfig, LoggerPolicy } from '../shared/index.ts';

function sameRules(left: readonly string[] = [], right: readonly string[] = []): boolean {
    return left === right || (left.length === right.length && left.every((value, index) => value === right[index]));
}

export function samePolicy(left: LoggerPolicy, right: LoggerPolicy): boolean {
    return (
        left === right ||
        (left.enabled === right.enabled &&
            left.level === right.level &&
            left.maxFileBytes === right.maxFileBytes &&
            sameRules(left.sanitizer?.keys, right.sanitizer?.keys) &&
            sameRules(left.sanitizer?.paths, right.sanitizer?.paths))
    );
}

// Путь сверяем отдельно: при записи хост нормализует пустую строку в отсутствие настройки.
export function sameSettings(left: LoggerConfig, right: LoggerConfig): boolean {
    if (!samePolicy(left, right)) return false;
    if (left.plugins === right.plugins) return true;
    const names = Object.keys(left.plugins ?? {});
    return (
        names.length === Object.keys(right.plugins ?? {}).length &&
        names.every(name => {
            const current = left.plugins?.[name];
            const saved = right.plugins?.[name];
            return current && saved && samePolicy(current, saved);
        })
    );
}
