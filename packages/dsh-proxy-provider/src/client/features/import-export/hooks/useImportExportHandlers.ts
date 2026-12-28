import { useRef, useState } from 'react';
import { notifyProxy } from '../../../app/proxyNotifications.ts';
import { proxyStore, safeError } from '../../../app/proxyStore.ts';
import { profileSession } from '../../profiles/profileSession.ts';

interface ImportedPayloadCandidate {
    readonly encryptedCredentials?: boolean;
    readonly profiles?: ReadonlyArray<{ readonly auth?: { readonly exportCipher?: string } }>;
    readonly config?: { readonly profiles?: ImportedPayloadCandidate['profiles'] };
}

export interface FileTransfer {
    readonly sample?: () => Promise<string>;
    readonly download: (data: object) => void;
}

const localFiles: FileTransfer = {
    download(data) {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'dsh-proxy-provider-settings.json';
        document.body.appendChild(link);
        try {
            link.click();
        } finally {
            link.remove();
            URL.revokeObjectURL(url);
        }
    }
};

export function useImportExportHandlers(files: FileTransfer = localFiles) {
    const [exportOpen, setExportOpen] = useState(false);
    const [withCredentials, setWithCredentials] = useState(false);
    const [payload, setPayload] = useState<ImportedPayloadCandidate | null>(null);
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [chooseFile, setChooseFile] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    function reset() {
        setChooseFile(false);
        setExportOpen(false);
        setWithCredentials(false);
        setPayload(null);
        setPassword('');
        setError(null);
    }

    async function transfer(action: (current: () => boolean) => Promise<void>, fallback: string) {
        if (profileSession.current.saving || proxyStore.snapshot.error === 'proxyOwnerRequired') return;
        const owner = proxyStore.lifetime;
        const current = () => owner === proxyStore.lifetime;
        profileSession.update({ saving: 'transfer' });
        setError(null);
        try {
            await action(current);
        } catch (err) {
            if (!current()) return;
            const message = safeError(err instanceof Error ? err.message : undefined, fallback);
            if (message === 'Invalid password for encrypted credentials' && payload) setError(message);
            else notifyProxy(message, 'error');
        } finally {
            if (current()) profileSession.update({ saving: false });
        }
    }

    function confirmExport() {
        if (withCredentials && !password) return setError('Please enter a password to encrypt credentials.');
        void transfer(async current => {
            const data = await proxyStore.exportConfig(
                withCredentials ? { includeCredentials: true, password } : { includeCredentials: false }
            );
            if (!current()) return;
            files.download(data);
            reset();
            notifyProxy(
                withCredentials
                    ? 'Settings and password-encrypted credentials exported to dsh-proxy-provider-settings.json'
                    : 'Proxy settings (without credentials) exported to dsh-proxy-provider-settings.json'
            );
        }, 'Failed to export settings');
    }

    function readFile(text: () => Promise<string>) {
        if (profileSession.dirty) return;
        reset();
        void transfer(async current => {
            let parsed: ImportedPayloadCandidate;
            try {
                parsed = JSON.parse(await text()) as ImportedPayloadCandidate;
            } catch {
                // Сообщение JSON.parse может содержать фрагмент файла с учётными данными.
                if (current()) setError('Invalid JSON file for proxy settings import');
                return;
            }
            if (!current()) return;
            const profiles = parsed?.profiles ?? parsed?.config?.profiles ?? [];
            if (
                parsed?.encryptedCredentials ||
                (Array.isArray(profiles) && profiles.some(p => typeof p?.auth?.exportCipher === 'string' && p.auth.exportCipher))
            ) {
                setPayload(parsed);
                return;
            }
            await proxyStore.importConfig(parsed);
            if (!current()) return;
            profileSession.clear();
            notifyProxy('importSuccess', 'success', profiles.length);
        }, 'Failed to import proxy configuration');
    }

    function confirmImport(skipCredentials: boolean) {
        if (!payload || profileSession.dirty) return;
        if (!skipCredentials && !password) return setError('Please enter the password to decrypt imported credentials.');
        void transfer(async current => {
            await proxyStore.importConfig(payload, { password: skipCredentials ? '' : password, skipCredentials });
            if (!current()) return;
            const count = (payload.profiles ?? payload.config?.profiles ?? []).length;
            reset();
            profileSession.clear();
            notifyProxy(skipCredentials ? 'importWithoutCredentials' : 'importWithCredentials', 'success', count);
        }, 'Failed to decrypt and import proxy settings');
    }

    return {
        fileInputRef,
        exportOpen,
        password,
        error,
        withCredentials,
        importing: Boolean(payload),
        reset,
        confirmImport,
        confirmExport,
        chooseFile,
        sampleMode: Boolean(files.sample),
        setPassword: (value: string) => {
            setPassword(value);
            setError(null);
        },
        setWithCredentials: (checked: boolean) => {
            setWithCredentials(checked);
            setPassword('');
            setError(null);
        },
        openExport: () => {
            reset();
            setExportOpen(true);
        },
        openImport: (afterSave = false) => {
            if (files.sample) readFile(files.sample);
            // Диалог выбора файла требует живого пользовательского жеста даже после долгого сохранения.
            else if (
                !fileInputRef.current ||
                (afterSave ? !navigator.userActivation?.isActive : navigator.userActivation?.isActive === false)
            )
                setChooseFile(true);
            else fileInputRef.current.click();
        },
        handleFile: (input: HTMLInputElement) => {
            const file = input.files?.[0];
            input.value = '';
            if (file) readFile(() => file.text());
        }
    };
}

export type ImportExportHandlersState = ReturnType<typeof useImportExportHandlers>;
