import type { SanitizerRules } from '../shared/index.ts';
import { isValidSanitizerRule } from '../shared/sanitizerRules.ts';

export function ruleFieldId(scope: string, kind: keyof SanitizerRules, index: number): string {
    return `${kind}-${index}-${scope}`;
}

export function invalidRuleId(scope: string, rules: SanitizerRules | undefined): string | undefined {
    for (const kind of ['keys', 'paths'] as const) {
        const index = rules?.[kind]?.findIndex(value => !isValidSanitizerRule(kind, value)) ?? -1;
        if (index >= 0) return ruleFieldId(scope, kind, index);
    }
    return undefined;
}
