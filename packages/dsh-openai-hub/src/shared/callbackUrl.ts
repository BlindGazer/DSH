import type { OpenAIHubLogEvent } from './logging.ts';

type CallbackIssue = Exclude<OpenAIHubLogEvent['callbackError'], 'inactive_prompt' | undefined>;

// Одинаковые правила до отправки формы и на границе Host. Причина не содержит частей адреса.
export function parseCallbackUrl(input: string): { url: string } | { issue: CallbackIssue } {
    const pasted = input.trim();
    const raw = pasted.startsWith('localhost:1455/auth/callback?') ? `http://${pasted}` : pasted;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return { issue: 'invalid_url' };
    }
    if (
        url.protocol !== 'http:' ||
        url.hostname !== 'localhost' ||
        url.port !== '1455' ||
        url.pathname !== '/auth/callback' ||
        url.username ||
        url.password ||
        url.hash
    )
        return { issue: 'invalid_endpoint' };
    // Дополнительные метаданные допустимы. Только code и state обязательны и уникальны.
    if (url.searchParams.getAll('code').length > 1) return { issue: 'duplicate_code' };
    if (url.searchParams.getAll('state').length > 1) return { issue: 'duplicate_state' };
    if (!url.searchParams.get('code')?.trim()) return { issue: 'missing_code' };
    if (!url.searchParams.get('state')?.trim()) return { issue: 'missing_state' };
    return { url: raw };
}
