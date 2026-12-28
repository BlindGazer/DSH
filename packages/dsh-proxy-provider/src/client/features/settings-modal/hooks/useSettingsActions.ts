import { type FocusEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasCurrentSettings, type ProxyClientSnapshot, proxyStore } from '../../../app/proxyStore.ts';
import { type FileTransfer, useImportExportHandlers } from '../../import-export/hooks/useImportExportHandlers.ts';
import { useProfileActions } from '../../profiles/hooks/useProfileActions.ts';
import { type Destination, profileSession } from '../../profiles/profileSession.ts';

let pageTransition: (() => void) | undefined;

interface SavedTransition {
    readonly destination: Destination;
    readonly owner: number;
}

export function openModelSettings() {
    if (pageTransition) pageTransition();
    else proxyStore.publish({ modalOpen: 'models' });
}

export function useModelsModal(open: boolean) {
    useEffect(() => {
        if (!open) return;
        void proxyStore.refresh();
        return () => {
            if (proxyStore.snapshot.modalOpen === 'models') proxyStore.publish({ modalOpen: false });
        };
    }, [open]);
}

export function useSettingsActions(snap: ProxyClientSnapshot, onClose?: () => void, files?: FileTransfer) {
    const surface = onClose ? 'models' : 'page';
    const actions = useProfileActions(snap, surface);
    const io = useImportExportHandlers(files);
    const [providerSearch, setProviderSearch] = useState('');
    const [usedOnly, setUsedOnly] = useState(true);
    // DSH может размонтировать старую вкладку до того, как пользователь нажмёт шестерёнку.
    const [pending, setPending] = useState<Destination | null>(() =>
        profileSession.dirty && !profileSession.current.saving && profileSession.current.surface !== surface ? surface : null
    );
    const [saved, setSaved] = useState<SavedTransition | null>(null);
    const [retrying, setRetrying] = useState(false);

    async function retry() {
        if (retrying) return;
        setRetrying(true);
        try {
            await proxyStore.refresh();
        } finally {
            setRetrying(false);
        }
    }

    function proceed(destination: Destination, afterSave = false) {
        if (typeof destination !== 'string') actions.edit(destination.profileId);
        else if (destination === 'import') io.openImport(afterSave);
        else if (destination === 'close') onClose?.();
        else if (destination === 'models' && surface === 'page') proxyStore.publish({ modalOpen: 'models' });
    }

    function request(destination: Destination) {
        if (actions.busy || pending || actions.deleteConfirmProfile) return;
        if (saved) setSaved(null);
        if (io.importing || io.exportOpen) {
            if (hasCurrentSettings(snap)) return;
            io.reset();
        }
        if (profileSession.dirty) setPending(destination);
        else {
            profileSession.clear();
            proceed(destination);
        }
    }

    // Успешная запись не гарантирует, что завершилось последнее чтение. Ждём завершения
    // отрисовки: после повтора загрузки нужен уже новый элемент выбора файла.
    useLayoutEffect(() => {
        if (!saved || !hasCurrentSettings(snap) || actions.busy) return;
        let active = true;
        queueMicrotask(() => {
            if (!active || saved.owner !== proxyStore.lifetime || snap !== proxyStore.snapshot) return;
            setSaved(null);
            proceed(saved.destination, true);
        });
        return () => {
            active = false;
        };
    });

    useLayoutEffect(() => {
        if (surface !== 'page') return;
        pageTransition = () => request('models');
        return () => {
            pageTransition = undefined;
        };
    });

    async function decide(choice: 'save' | 'discard' | 'stay') {
        if (actions.busy || !pending) return;
        if (choice === 'stay') {
            profileSession.update({ surface });
            setPending(null);
            return;
        }
        if (choice === 'discard') {
            setPending(null);
            profileSession.clear();
            proceed(pending);
            return;
        }
        const owner = proxyStore.lifetime;
        const ok = await actions.save();
        if (owner !== proxyStore.lifetime) return;
        setPending(null);
        if (ok) setSaved({ destination: pending, owner });
    }

    const cancelTransition = saved ? () => setSaved(null) : undefined;
    return {
        actions,
        io,
        pending,
        retry,
        retrying,
        request,
        decide,
        cancelTransition,
        routes: { providerSearch, setProviderSearch, usedOnly, setUsedOnly }
    };
}

export type SettingsActions = ReturnType<typeof useSettingsActions>;

// После установки фокуса Modal выбираем безопасное действие только при открытии, не при смене языка.
export function useConfirmationFocus(open: boolean) {
    const label = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        if (open) label.current?.closest('button')?.focus();
    }, [open]);
    return label;
}

// После записи Modal может закрыться до разблокировки кнопки, а удалённой строки уже нет.
export function useActionFocus(blocked: boolean) {
    const opener = useRef<HTMLButtonElement | null>(null);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const form = ref.current;
        const button = opener.current;
        if (blocked || !form || !button) return;
        const active = form.ownerDocument.activeElement;
        if (active !== form.ownerDocument.body && !active?.contains(form)) return;
        if (form.contains(button)) button.focus();
        else form.querySelector<HTMLButtonElement>('section button:enabled')?.focus();
    }, [blocked]);
    function onFocusCapture(event: FocusEvent<HTMLDivElement>) {
        opener.current = event.target instanceof HTMLButtonElement ? event.target : null;
    }
    return { ref, onFocusCapture };
}
