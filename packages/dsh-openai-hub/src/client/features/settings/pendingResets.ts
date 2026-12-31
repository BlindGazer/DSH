import { ResetStorageKey as prefix } from '../../../shared/constants/runtime.ts';
import { type AccountSnapshot, type ResetRequest, ResetRequestSchema } from '../../../shared/remote.ts';

const creditKey = (label: string) => `${prefix}-credit:${label}`;
const requestKey = (label: string) => `${prefix}-request:${label}`;
const scopeKey = (label: string) => `${prefix}-scope:${label}`;

// Вкладка сохраняет разрешенный повтор между открытиями. Если хранилище закрыто,
// удерживаем тот же ключ в контроллере. В автономном демо нет доступа к хранилищу.
export class PendingResets {
    private readonly requests = new Map<string, ResetRequest>();
    constructor(private readonly persistent = true) {}

    // При перезапуске до ответа о переименовании только серверная метка связывает прежний ID с новым.
    restore({ accountLabel, resetScope }: AccountSnapshot) {
        const direct = this.get(accountLabel);
        if (direct?.resetScope === resetScope) return direct;
        if (!resetScope) return;
        const original = this.findByScope(resetScope);
        return original && this.move(original, accountLabel);
    }

    private findByScope(scope: string) {
        for (const request of this.requests.values()) if (request.resetScope === scope) return request;
        if (!this.persistent) return;
        try {
            const start = scopeKey('');
            for (let index = 0; index < window.sessionStorage.length; index++) {
                const key = window.sessionStorage.key(index);
                if (!key?.startsWith(start) || window.sessionStorage.getItem(key) !== scope) continue;
                const request = this.get(key.slice(start.length));
                if (request?.resetScope === scope) return request;
            }
        } catch {
            // Если хранилище закрыто, доступны только запросы текущего клиента.
        }
        return undefined;
    }

    move(request: ResetRequest, accountLabel: string) {
        const moved = { ...request, accountLabel };
        this.set(moved);
        this.clear(request.accountLabel);
        return moved;
    }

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
