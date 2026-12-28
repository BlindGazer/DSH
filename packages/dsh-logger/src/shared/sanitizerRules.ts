export const MAX_SANITIZER_RULES = 256;

export function hasControlCharacter(value: string): boolean {
    return Array.from(value).some(character => {
        const codePoint = character.codePointAt(0);
        return codePoint !== undefined && (codePoint < 32 || codePoint === 127);
    });
}

export function isValidSanitizerRule(kind: 'keys' | 'paths', value: string): boolean {
    if (kind === 'keys') return value.length > 0 && value.length <= 128 && !hasControlCharacter(value);
    return /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/u.test(value);
}
