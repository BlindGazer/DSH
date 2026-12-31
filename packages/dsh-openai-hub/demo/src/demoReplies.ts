type Reply = 'check' | 'work' | 'rename' | 'models' | 'catalog' | 'login' | 'change';

// Задерживаем отдельный ответ службы, а не часы клиента или следующий пользовательский шаг.
export function demoReplies() {
    const listeners = new Set<() => void>();
    const pending = new Map<Reply, (failed: boolean) => void>();
    let state: Partial<Record<Reply, 'armed' | 'waiting'>> = {};
    const notify = () => {
        for (const listener of listeners) listener();
    };
    const finish = (key: Reply, failed = false) => {
        const release = pending.get(key);
        if (!release) return;
        pending.delete(key);
        state = { ...state };
        delete state[key];
        release(failed);
        notify();
    };
    return {
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getSnapshot: () => state,
        arm(...keys: Reply[]) {
            for (const key of keys) if (!state[key]) state = { ...state, [key]: 'armed' };
            notify();
        },
        wait(key: Reply) {
            if (state[key] !== 'armed') return;
            return new Promise<void>((resolve, reject) => {
                pending.set(key, failed => (failed ? reject(new Error('Synthetic response failure')) : resolve()));
                state = { ...state, [key]: 'waiting' };
                notify();
            });
        },
        finish,
        releaseAll() {
            for (const key of pending.keys()) finish(key);
        }
    };
}
