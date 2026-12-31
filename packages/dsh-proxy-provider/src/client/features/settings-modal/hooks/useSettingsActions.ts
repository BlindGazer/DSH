import { type FocusEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasCurrentSettings, type ProxyClientSnapshot, proxyStore } from '../../../app/proxyStore.ts';
import { type FileTransfer, useImportExportHandlers } from '../../import-export/hooks/useImportExportHandlers.ts';
import { useProfileActions } from '../../profiles/hooks/useProfileActions.ts';
import { type Destination, profileSession } from '../../profiles/profileSession.ts';

let pageTransition: (() => void) | undefined;
let openingProvider: string | undefined;

interface SavedTransition {
    readonly destination: Destination;
    readonly owner: number;
}

export function openModelSettings(providerId?: string) {
    openingProvider = providerId;
    if (pageTransition) pageTransition();
    else proxyStore.publish({ modalOpen: 'models' });
}

// При отзыве доступа кнопка исчезает. Запоминаем для одного окна только ключ, а не удалённый узел карточки.
function takeProviderFocus(bar: HTMLDivElement | null) {
    const providerId = openingProvider;
    openingProvider = undefined;
    return () => {
        if (!providerId || !bar?.isConnected || bar.ownerDocument.activeElement !== bar.ownerDocument.body) return;
        const entries = bar.ownerDocument.querySelectorAll<HTMLElement>('[data-proxy-settings-provider]');
        for (const entry of entries) {
            if (entry.dataset.proxySettingsProvider !== providerId || entry.closest('[hidden], [inert]')) continue;
            entry.querySelector('button')?.focus();
            if (entry.contains(bar.ownerDocument.activeElement)) return;
        }
        bar.querySelector('button')?.focus();
    };
}

export function useModelsModal(open: boolean) {
    const footer = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const restoreFocus = takeProviderFocus(footer.current);
        void proxyStore.refresh();
        return () => {
            if (proxyStore.snapshot.modalOpen === 'models') proxyStore.publish({ modalOpen: false });
            restoreFocus();
        };
    }, [open]);
    return footer;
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
    const blocked = Boolean(pending || saved || io.importing || io.exportOpen || actions.deleteConfirmProfile);
    const focus = useActionFocus(blocked || actions.busy || io.chooseFile || retrying, Boolean(snap.error));
    return {
        actions,
        blocked,
        focus,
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

// После установки фокуса Modal выбираем безопасное действие при открытии или смене назначений, не при смене языка.
export function useConfirmationFocus(open: boolean | string) {
    const label = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        if (open) label.current?.closest('button')?.focus();
    }, [open]);
    return label;
}

// После записи Modal может закрыться до разблокировки кнопки, а удалённой строки или кнопки повтора уже нет.
function useActionFocus(blocked: boolean, unavailable: boolean) {
    const opener = useRef<HTMLButtonElement | null>(null);
    const ref = useRef<HTMLElement>(null);
    useEffect(() => {
        const form = ref.current;
        const button = opener.current;
        if (blocked || !form || !button) return;
        const active = form.ownerDocument.activeElement;
        if (active !== form.ownerDocument.body && !active?.contains(form)) return;
        if (form.contains(button)) button.focus();
        else if (!unavailable)
            (
                form.querySelector<HTMLButtonElement>('[data-profile-actions] > button:enabled') ??
                form.querySelector<HTMLButtonElement>('section button:enabled')
            )?.focus();
    }, [blocked, unavailable]);
    function onFocusCapture(event: FocusEvent<HTMLElement>) {
        // После сохранения запрос файла может потребовать ещё одного нажатия. Обе временные кнопки исчезнут.
        if (event.target.closest('[data-import-chooser]')) {
            opener.current = event.currentTarget.querySelector<HTMLButtonElement>('[data-transfer-actions] button');
            return;
        }
        opener.current = event.target instanceof HTMLButtonElement ? event.target : null;
    }
    return { ref, onFocusCapture };
}
