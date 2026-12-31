import type { DshActiveLocale } from '@kalex/dsh-core';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import type { AccountSnapshot } from '../../../shared/remote.ts';

const periods = new Map<number, OpenAICodexText>([
    [3600, 'hourlyLimit'],
    [18_000, 'fiveHourLimit'],
    [86_400, 'dailyLimit'],
    [604_800, 'weeklyLimit']
]);

export function quotaWindows(limits: AccountSnapshot['usageLimits'], locale: DshActiveLocale, text: (key: OpenAICodexText) => string) {
    const number = new Intl.NumberFormat(locale);
    return limits.map(({ name, windowSeconds, usedPercent, resetAt }, index) => {
        const period = periods.get(windowSeconds);
        const label = period ? (name === 'Codex' ? text(period) : `${name}: ${text(period)}`) : name;
        const remaining = Math.max(0, Math.min(100, Math.round(100 - usedPercent)));
        // У сервиса могут совпадать и имя, и период двух разных лимитов.
        return {
            key: `${name}-${windowSeconds}-${index}`,
            label,
            remaining,
            value: `${number.format(remaining)}%`,
            resetAt,
            windowSeconds
        };
    });
}
