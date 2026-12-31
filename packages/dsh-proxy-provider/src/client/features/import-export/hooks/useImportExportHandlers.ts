import { useRef, useState } from 'react';
import { proxyLogger } from '../../../app/proxyLogger.ts';
import { notifyProxy } from '../../../app/proxyNotifications.ts';
import { proxyStore, UnconfirmedWriteError } from '../../../app/proxyStore.ts';
import { profileSession } from '../../profiles/profileSession.ts';
import { type ImportedPayload, parseImportFile } from '../parseImportFile.ts';

export interface FileTransfer {
    readonly sample?: () => Promise<string | null>;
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
    const [payload, setPayload] = useState<ImportedPayload | null>(null);
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [passwordError, setPasswordError] = useState<string | null>(null);
    const [chooseFile, setChooseFile] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    function reset() {
        setChooseFile(false);
        setExportOpen(false);
        setWithCredentials(false);
        setPayload(null);
        setPassword('');
        setError(null);
        setPasswordError(null);
    }

    async function transfer(operation: 'import' | 'export', action: (current: () => boolean) => Promise<void>) {
        if (profileSession.current.saving || proxyStore.snapshot.error === 'proxyOwnerRequired') return;
        const owner = proxyStore.lifetime;
        const current = () => owner === proxyStore.lifetime;
        profileSession.update({ saving: 'transfer' });
        setError(null);
        setPasswordError(null);
        try {
            await action(current);
        } catch (err) {
            if (!current()) return;
            if (
                operation === 'export' &&
                withCredentials &&
                err instanceof Error &&
                err.message === 'Encryption password is required when exporting credentials'
            ) {
                setPasswordError(err.message);
            } else notifyFailure(operation);
        } finally {
            if (current()) profileSession.update({ saving: false });
        }
    }

    function confirmExport() {
        if (withCredentials && !password) return setPasswordError('Please enter a password to encrypt credentials.');
        void transfer('export', async current => {
            const data = await proxyStore.exportConfig(
                withCredentials ? { includeCredentials: true, password } : { includeCredentials: false }
            );
            if (!current()) return;
            try {
                files.download(data);
            } catch {
                fileFailure('export');
                return;
            }
            reset();
        });
    }

    async function applyImport(data: ImportedPayload, current: () => boolean, skipCredentials?: boolean) {
        const options = skipCredentials === undefined ? undefined : { password: skipCredentials ? '' : password, skipCredentials };
        let count: number | undefined;
        try {
            count = await proxyStore.importConfig(data, options);
        } catch (err) {
            if (!current()) return;
            if (err instanceof UnconfirmedWriteError) {
                // Импорт мог заменить настройки. Убираем файл и пароль, чтобы Enter не отправил их снова.
                reset();
                return notifyProxy('importUnconfirmed', 'error');
            }
            const message = err instanceof Error ? err.message : '';
            if (
                message === 'Invalid password for encrypted credentials' ||
                message === 'PASSWORD_REQUIRED: This export file contains encrypted credentials. Please enter the decryption password.'
            ) {
                setPayload(data);
                setPasswordError(message);
                return;
            }
            if (
                message === 'Invalid import file: expected a JSON object' ||
                message === 'Invalid import file: "profiles" array is required' ||
                message === 'Invalid encrypted credential format in import file' ||
                message === 'Request body too large'
            )
                return setError(message);
            throw err;
        }
        if (!current() || count === undefined) return;
        reset();
        profileSession.clear();
        if (skipCredentials) notifyProxy('importWithoutCredentials', 'warning', count);
        else notifyProxy('importSuccess', 'success', count);
    }

    function readFile(text: () => Promise<string | null>) {
        if (profileSession.dirty) return;
        reset();
        void transfer('import', async current => {
            let contents: string | null;
            try {
                contents = await text();
            } catch {
                if (current()) fileFailure('import');
                return;
            }
            if (!current() || contents === null) return;
            const parsed = parseImportFile(contents);
            if (typeof parsed === 'string') return setError(parsed);
            if (parsed.encrypted) return setPayload(parsed.payload);
            await applyImport(parsed.payload, current);
        });
    }

    function confirmImport(skipCredentials: boolean) {
        if (!payload || profileSession.dirty) return;
        if (!skipCredentials && !password) return setPasswordError('Please enter the password to decrypt imported credentials.');
        void transfer('import', current => applyImport(payload, current, skipCredentials));
    }

    return {
        fileInputRef,
        exportOpen,
        password,
        error,
        passwordError,
        withCredentials,
        importing: Boolean(payload),
        reset,
        confirmImport,
        confirmExport,
        chooseFile,
        sampleMode: Boolean(files.sample),
        setPassword: (value: string) => {
            setPassword(value);
            setPasswordError(null);
        },
        setWithCredentials: (checked: boolean) => {
            setWithCredentials(checked);
            setPassword('');
            setPasswordError(null);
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
            ) {
                reset();
                setChooseFile(true);
            } else {
                reset();
                try {
                    fileInputRef.current.click();
                } catch {
                    fileFailure('import');
                }
            }
        },
        handleFile: (input: HTMLInputElement) => {
            const file = input.files?.[0];
            input.value = '';
            if (file) readFile(() => file.text());
        }
    };
}

export type ImportExportHandlersState = ReturnType<typeof useImportExportHandlers>;

function fileFailure(operation: 'import' | 'export') {
    proxyLogger.error('Proxy Provider: file transfer failed', { event: 'proxy_file_failed', operation });
    notifyFailure(operation);
}

function notifyFailure(operation: 'import' | 'export') {
    notifyProxy(operation === 'import' ? 'Failed to import proxy configuration' : 'Failed to export proxy configuration', 'error');
}
