import { createSnapshotStore } from './snapshotStore.ts';

export interface DirectoryCallbacks {
    readonly onPicked: (path: string) => void;
    readonly onCancel: () => void;
    readonly onError: (message: string) => void;
}

interface DirectoryRequest extends DirectoryCallbacks {
    readonly id: number;
}

export function createDirectoryPicker() {
    const active = createSnapshotStore<DirectoryRequest | undefined>(undefined);
    let disposed = false;
    let sequence = 0;

    function pick(): Promise<string | undefined> {
        if (disposed || active.getSnapshot()) return Promise.resolve(undefined);
        return new Promise((resolve, reject) => {
            const id = ++sequence;
            const finish = (result?: string | Error): void => {
                // Ответ закрытого системного диалога не должен завершить следующий выбор.
                if (active.getSnapshot()?.id !== id) return;
                active.set(undefined);
                if (result instanceof Error) reject(result);
                else resolve(result);
            };
            active.set({ id, onPicked: finish, onCancel: () => finish(), onError: message => finish(new Error(message)) });
        });
    }

    return {
        pick,
        subscribe: active.subscribe,
        getSnapshot: active.getSnapshot,
        dispose() {
            disposed = true;
            active.getSnapshot()?.onCancel();
        }
    };
}
