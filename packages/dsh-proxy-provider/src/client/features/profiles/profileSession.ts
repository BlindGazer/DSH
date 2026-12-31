import { useSyncExternalStore } from 'react';
import type { ProfileDraft, TestConnectionResult } from '../../../shared/models/ProxyModels.ts';

export type Destination = 'models' | 'page' | 'close' | 'import' | { readonly profileId: string };

interface EditorState {
    readonly draft: ProfileDraft | null;
    readonly initial: ProfileDraft | null;
    readonly initialUrl: string;
    readonly testUrl: string;
    readonly isNew: boolean;
    readonly deleteBlocked: boolean;
    readonly saving: false | 'profile' | 'transfer' | { readonly deleting: string };
    readonly testing: boolean;
    readonly result: TestConnectionResult | null;
    readonly error: 'name' | 'host' | 'port' | 'url' | null;
    readonly surface: 'models' | 'page';
}

const empty: EditorState = {
    draft: null,
    initial: null,
    initialUrl: '',
    testUrl: '',
    isNew: false,
    deleteBlocked: false,
    saving: false,
    testing: false,
    result: null,
    error: null,
    surface: 'page'
};

// Ввод учётных данных не публикуется в снимке карточек и не переживает отзыв доступа.
let state = empty;
const subscribers = new Set<() => void>();
const getSnapshot = () => state;
function subscribe(listener: () => void) {
    subscribers.add(listener);
    return () => subscribers.delete(listener);
}

export function useProfileSession() {
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function hasChanges({ draft, initial, initialUrl, testUrl }: EditorState) {
    return Boolean(
        draft &&
            initial &&
            (initialUrl !== testUrl || (Object.keys(initial) as (keyof ProfileDraft)[]).some(key => draft[key] !== initial[key]))
    );
}

export const profileSession = {
    get current() {
        return state;
    },
    get dirty() {
        return hasChanges(state);
    },
    update(patch: Partial<EditorState>) {
        state = { ...state, ...patch };
        for (const notify of subscribers) notify();
    },
    clear() {
        if (state !== empty) {
            state = empty;
            for (const notify of subscribers) notify();
        }
    }
};
