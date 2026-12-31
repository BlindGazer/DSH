import { type ResetRequest, ResetRequestSchema } from '../../../shared/remote.ts';

const prefix = '@kalex/dsh-openai-hub.pending-reset';
const creditKey = (label: string) => `${prefix}-credit:${label}`;
const requestKey = (label: string) => `${prefix}-request:${label}`;
const scopeKey = (label: string) => `${prefix}-scope:${label}`;

// Вкладка сохраняет разрешенный повтор между открытиями. Если хранилище закрыто,
// удерживаем тот же ключ в контроллере. В автономном демо нет доступа к хранилищу.
export class PendingResets {
    private readonly requests = new Map<string, ResetRequest>();
    constructor(private readonly persistent = true) {}

    get(accountLabel: string): ResetRequest | undefined {
        const existing = this.requests.get(accountLabel);
        if (existing || !this.persistent) return existing;
        try {
            const result = ResetRequestSchema.safeParse({
                accountLabel,
                resetScope: window.sessionStorage.getItem(scopeKey(accountLabel)) ?? undefined,
                creditId: window.sessionStorage.getItem(creditKey(accountLabel)),
                idempotencyKey: window.sessionStorage.getItem(requestKey(accountLabel)),
                confirmed: true
            });
            if (result.success && result.data.idempotencyKey[14] === '4') return result.data;
        } catch {
            return undefined;
        }
        return undefined;
    }

    set(request: ResetRequest) {
        this.requests.set(request.accountLabel, request);
        if (!this.persistent) return;
        try {
            // При частичной записи не смешиваем новый аккаунт с ключом старого запроса.
            window.sessionStorage.removeItem(requestKey(request.accountLabel));
            if (request.resetScope) window.sessionStorage.setItem(scopeKey(request.accountLabel), request.resetScope);
            else window.sessionStorage.removeItem(scopeKey(request.accountLabel));
            window.sessionStorage.setItem(creditKey(request.accountLabel), request.creditId);
            window.sessionStorage.setItem(requestKey(request.accountLabel), request.idempotencyKey);
        } catch {
            // Достаточно ключа в памяти контроллера до закрытия вкладки.
        }
    }

    clear(accountLabel: string, lastAccount = false) {
        this.requests.delete(accountLabel);
        if (lastAccount) this.requests.clear();
        if (!this.persistent) return;
        try {
            window.sessionStorage.removeItem(creditKey(accountLabel));
            window.sessionStorage.removeItem(requestKey(accountLabel));
            window.sessionStorage.removeItem(scopeKey(accountLabel));
            if (!lastAccount) return;
            for (let index = window.sessionStorage.length - 1; index >= 0; index--) {
                const key = window.sessionStorage.key(index);
                if (key?.startsWith(`${prefix}-`)) window.sessionStorage.removeItem(key);
            }
        } catch {
            // Вкладка может запрещать доступ к sessionStorage.
        }
    }
}
